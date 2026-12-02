(function () {
    const BIO = 'evrix_bio';
    const TRAVA_MS = 60000;
    const raiz = document.documentElement;
    const el = id => document.getElementById(id);
    let liberado = false;
    let tentando = false;
    let saindo = false;
    let oculto = 0;
    let usuario = null;
    const fila = [];
    const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const deB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const aleatorio = n => crypto.getRandomValues(new Uint8Array(n));
    const lerBio = () => { try { return JSON.parse(localStorage.getItem(BIO)); } catch (e) { return null; } };
    const estado = e => { el('auth-screen').dataset.estado = e; };
    const aviso = t => { const m = el('auth-msg'); m.textContent = t || ''; m.hidden = !t; };
    const suporta = async () => {
        try {
            return !!(window.isSecureContext && window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
        } catch (e) { return false; }
    };
    const traduzir = err => {
        const t = String(err && err.message || '').toLowerCase();
        if (err && err.status === 429 || t.includes('rate limit')) return 'Muitas tentativas. Aguarde um pouco e tente de novo.';
        if (t.includes('invalid login')) return 'E-mail ou senha incorretos.';
        if (t.includes('not confirmed')) return 'Confirme o e-mail antes de entrar.';
        if (t.includes('fetch') || t.includes('network')) return 'Sem conexão. Verifique a internet e tente de novo.';
        return 'Não foi possível entrar. Tente de novo.';
    };
    async function cadastrarBio(user) {
        const cred = await navigator.credentials.create({
            publicKey: {
                challenge: aleatorio(32),
                rp: { name: 'Evrix Financeiro', id: location.hostname },
                user: { id: new TextEncoder().encode(user.id), name: user.email, displayName: user.email },
                pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
                authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
                timeout: 60000,
                attestation: 'none'
            }
        });
        localStorage.setItem(BIO, JSON.stringify({ uid: user.id, id: b64(cred.rawId) }));
    }
    async function verificarBio(bio) {
        await navigator.credentials.get({
            publicKey: {
                challenge: aleatorio(32),
                allowCredentials: [{ type: 'public-key', id: deB64(bio.id), transports: ['internal'] }],
                userVerification: 'required',
                timeout: 60000
            }
        });
    }
    function liberar() {
        raiz.classList.remove('auth-lock');
        aviso('');
        const primeira = !liberado;
        liberado = true;
        if (primeira) fila.splice(0).forEach(f => f());
    }
    function mostrarLogin() {
        raiz.classList.add('auth-lock');
        aviso('');
        estado('login');
        setTimeout(() => { const e = el('auth-email'); if (e) e.focus(); }, 60);
    }
    function mostrarBloqueio() {
        raiz.classList.add('auth-lock');
        aviso('');
        el('auth-quem').textContent = usuario && usuario.email ? usuario.email : '';
        estado('bloqueado');
    }
    async function desbloquear(silencioso) {
        const bio = lerBio();
        if (!bio || tentando) return;
        tentando = true;
        try {
            await verificarBio(bio);
            liberar();
        } catch (e) {
            if (!silencioso) aviso('Não foi possível ler a digital. Toque no botão para tentar de novo.');
        }
        tentando = false;
    }
    function bloquear() {
        mostrarBloqueio();
        desbloquear(true);
    }
    async function sair() {
        if (saindo) return;
        saindo = true;
        try { await supabaseClient.auth.signOut(); } catch (e) {}
        location.reload();
    }
    async function iniciar() {
        let sessao = null;
        try {
            const r = await supabaseClient.auth.getSession();
            sessao = r.data && r.data.session;
        } catch (e) {}
        if (!sessao) return mostrarLogin();
        usuario = sessao.user;
        const bio = lerBio();
        if (bio && bio.uid !== usuario.id) localStorage.removeItem(BIO);
        if (bio && bio.uid === usuario.id && await suporta()) {
            mostrarBloqueio();
            desbloquear(true);
        } else liberar();
    }
    document.addEventListener('DOMContentLoaded', () => {
        const form = el('auth-form');
        const botao = el('auth-entrar');
        form.addEventListener('submit', async ev => {
            ev.preventDefault();
            const email = el('auth-email').value.trim();
            const senha = el('auth-senha').value;
            if (!email || !senha) return aviso('Preencha o e-mail e a senha.');
            aviso('');
            botao.disabled = true;
            botao.textContent = 'Entrando...';
            let res;
            try {
                res = await supabaseClient.auth.signInWithPassword({ email, password: senha });
            } catch (e) { res = { error: e }; }
            botao.disabled = false;
            botao.textContent = 'Entrar';
            if (res.error) return aviso(traduzir(res.error));
            usuario = res.data.user;
            el('auth-senha').value = '';
            const bio = lerBio();
            if (bio && bio.uid === usuario.id) return liberar();
            if (await suporta()) estado('ativar'); else liberar();
        });
        el('auth-olho').addEventListener('click', () => {
            const s = el('auth-senha');
            const mostrar = s.type === 'password';
            s.type = mostrar ? 'text' : 'password';
            el('auth-olho').setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
        });
        el('auth-digital').addEventListener('click', () => desbloquear(false));
        el('auth-usar-senha').addEventListener('click', async () => {
            localStorage.removeItem(BIO);
            if (liberado) return sair();
            try { await supabaseClient.auth.signOut({ scope: 'local' }); } catch (e) {}
            mostrarLogin();
        });
        el('auth-ativar').addEventListener('click', async () => {
            const b = el('auth-ativar');
            b.disabled = true;
            aviso('');
            try {
                await cadastrarBio(usuario);
                liberar();
                if (window.toast) toast('Digital ativada');
            } catch (e) {
                b.disabled = false;
                aviso('Não foi possível ativar a digital. Você pode tentar de novo no próximo login.');
            }
        });
        el('auth-pular').addEventListener('click', liberar);
        document.addEventListener('click', ev => { if (ev.target.closest('.auth-sair')) sair(); });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) { oculto = Date.now(); return; }
            if (liberado && oculto && Date.now() - oculto > TRAVA_MS && lerBio()) bloquear();
            oculto = 0;
        });
        supabaseClient.auth.onAuthStateChange(ev => {
            if (ev === 'SIGNED_OUT' && liberado && !saindo) { saindo = true; location.reload(); }
        });
        iniciar();
    });
    window.Auth = { aoLiberar: f => { if (liberado) f(); else fila.push(f); }, sair };
})();
