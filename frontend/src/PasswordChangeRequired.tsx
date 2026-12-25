import { useAuth } from './AuthContext';
import { Logo } from './components/Logo';
import { PasswordChangeForm } from './components/PasswordChangeForm';

export const PasswordChangeRequired = () => {
  const { logout } = useAuth();
  return (
    <div className="login-page">
      <main className="login-content">
        <section className="premium-card login-card" aria-labelledby="password-required-title">
          <div className="login-card-heading">
            <div className="login-logo"><Logo size="100%" /></div>
            <h1 id="password-required-title" className="password-required-title">Yeni şifrenizi belirleyin</h1>
            <p className="login-description">
              Size verilen şifre geçicidir. Devam etmek için yalnız sizin bildiğiniz bir şifre seçin.
            </p>
          </div>
          <PasswordChangeForm renderActions={(submitting) => (
            <>
              <button type="submit" className="btn-primary login-submit" disabled={submitting}>
                {submitting ? 'Kaydediliyor…' : 'Şifreyi kaydet ve devam et'}
              </button>
              <button type="button" className="btn-secondary password-required-logout" onClick={() => void logout()} disabled={submitting}>
                Çıkış yap
              </button>
            </>
          )} />
        </section>
      </main>
    </div>
  );
};
