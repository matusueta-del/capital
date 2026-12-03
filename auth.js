(() => {
  const KEY = 'capital-biometric-v1';
  const TIMEOUT = 30000;

  let locked = false;
  let hiddenAt = 0;
  let busy = false;

  const random = () =>
    crypto.getRandomValues(new Uint8Array(32));

  const encode = buffer =>
    btoa(String.fromCharCode(...new Uint8Array(buffer)));

  const decode = value =>
    Uint8Array.from(atob(value), c => c.charCodeAt(0));

  const enabled = () => !!localStorage.getItem(KEY);

  async function authenticate() {
    const id = localStorage.getItem(KEY);

    if (!id) throw new Error('Protección no configurada');

    const credential = await navigator.credentials.get({
      publicKey: {
        challenge: random(),
        allowCredentials: [{
          type: 'public-key',
          id: decode(id)
        }],
        userVerification: 'required',
        timeout: 60000
      }
    });

    if (!credential || encode(credential.rawId) !== id) {
      throw new Error('Autenticación inválida');
    }

    const flags = new Uint8Array(
      credential.response.authenticatorData
    )[32];

    if (!(flags & 4)) {
      throw new Error('Identidad no verificada');
    }

    return true;
  }

  async function enable() {
    if (busy) return;
    busy = true;

    try {
      if (!window.PublicKeyCredential ||
          !await PublicKeyCredential
            .isUserVerifyingPlatformAuthenticatorAvailable()) {
        throw new Error(
          'Autenticación biométrica no disponible'
        );
      }

      const credential = await navigator.credentials.create({
        publicKey: {
          challenge: random(),
          rp: {
            name: 'CAPITAL Private Finance'
          },
          user: {
            id: random(),
            name: 'capital-private',
            displayName: 'CAPITAL'
          },
          pubKeyCredParams: [
            {type: 'public-key', alg: -7},
            {type: 'public-key', alg: -257}
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            residentKey: 'preferred',
            userVerification: 'required'
          },
          timeout: 60000,
          attestation: 'none'
        }
      });

      if (!credential) throw new Error();

      localStorage.setItem(
        KEY, encode(credential.rawId)
      );

      alert('Protección activada correctamente.');
      refreshSettings();

    } catch (error) {
      alert('No se pudo activar: ' + error.message);
    } finally {
      busy = false;
    }
  }

  function unlock() {
    locked = false;
    hiddenAt = 0;

    document.getElementById('capital-lock')?.remove();
    document.body.classList.remove('capital-locked');
  }

  function lock() {
    if (!enabled() || locked) return;

    locked = true;
    document.body.classList.add('capital-locked');

    const screen = document.createElement('div');
    screen.id = 'capital-lock';

    screen.innerHTML = `
      <div class="lock-center">
        <svg width="82" height="82"
          viewBox="0 0 100 100"
          fill="none" stroke="currentColor"
          stroke-width="4" stroke-linecap="round"
          stroke-linejoin="round">
          <path d="M12 32V20Q12 12 20 12H32
          M68 12H80Q88 12 88 20V32
          M88 68V80Q88 88 80 88H68
          M32 88H20Q12 88 12 80V68"/>
          <path d="M33 33V43M67 33V43
          M51 36V54Q51 59 45 59
          M33 68Q50 82 67 68"/>
        </svg>

        <h2>Capittal bloqueado</h2>
        <p>Verificá tu identidad para continuar</p>

        <button id="capital-unlock">
          Desbloquear con Face ID
        </button>

        <p id="capital-auth-message"></p>
      </div>

      <small class="lock-footer">
        ACCESO PRIVADO
      </small>
    `;

    const header = document.querySelector('body > .capital-header')?.cloneNode(true);
    if (header) {
      const refresh = header.querySelector('[data-capital-refresh]');
      refresh.removeAttribute('id');
      refresh.hidden = false;
      screen.prepend(header);
    }
    document.body.appendChild(screen);

    document.getElementById('capital-unlock')
      .onclick = async () => {

      if (busy) return;
      busy = true;

      try {
        await authenticate();
        unlock();
      } catch {
        document.getElementById(
          'capital-auth-message'
        ).textContent =
          'No se pudo verificar tu identidad. Reintentá.';
      } finally {
        busy = false;
      }
    };
  }

  async function disable() {
    if (busy) return;
    busy = true;

    try {
      await authenticate();

      if (confirm('¿Desactivar la protección?')) {
        localStorage.removeItem(KEY);
        unlock();
        refreshSettings();
      }
    } catch {
      alert('No se pudo verificar tu identidad.');
    } finally {
      busy = false;
    }
  }

  function refreshSettings() {
    const main = document.querySelector('#main');
    if (!main) return;

    const heading = main.querySelector('h2');

    if (!heading ||
        heading.textContent !== 'Ajustes') return;

    let panel = document.getElementById(
      'capital-security'
    );

    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'capital-security';
      heading.after(panel);
    }

    panel.innerHTML = `
      <h3>Seguridad</h3>
      <p>Face ID y bloqueo automático</p>
      <p class="gold">
        ${enabled() ? 'Protección activada' :
          'Protección desactivada'}
      </p>
      <button id="capital-security-toggle">
        ${enabled() ? 'Desactivar protección' :
          'Activar Face ID'}
      </button>
      ${enabled() ?
        '<button id="capital-lock-now">Bloquear ahora</button>'
        : ''}
    `;

    panel.querySelector(
      '#capital-security-toggle'
    ).onclick = enabled() ? disable : enable;

    const button = panel.querySelector(
      '#capital-lock-now'
    );

    if (button) button.onclick = lock;
  }

  const observer = new MutationObserver(() => {
    if (!document.getElementById('capital-security')) {
      refreshSettings();
    }
  });

  observer.observe(document.querySelector('#main'), {
    childList: true
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
    } else {
      if (hiddenAt &&
          Date.now() - hiddenAt >= TIMEOUT) {
        lock();
      }
      hiddenAt = 0;
    }
  });

  window.addEventListener('pageshow', event => {
    if (event.persisted) lock();
  });

  refreshSettings();

  if (enabled()) lock();

})();
