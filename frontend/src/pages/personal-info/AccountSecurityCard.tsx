import { useState } from 'react';
import { KeyRound, LockKeyhole } from 'lucide-react';
import { PasswordChangeForm } from '../../components/PasswordChangeForm';

export const AccountSecurityCard = () => {
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(false);

  return (
    <section className="profile-details-card" aria-labelledby="profile-security-title">
      <header className="profile-details-card-header">
        <div className="profile-details-card-title">
          <span aria-hidden="true"><LockKeyhole size={19} /></span>
          <h2 id="profile-security-title">Hesap Güvenliği</h2>
        </div>
      </header>
      {editing ? (
        <PasswordChangeForm
          onChanged={() => { setEditing(false); setChanged(true); }}
          renderActions={(submitting) => (
            <div className="profile-card-actions">
              <button type="button" className="btn-secondary" onClick={() => setEditing(false)} disabled={submitting}>İptal</button>
              <button type="submit" className="btn-primary" disabled={submitting}>{submitting ? 'Kaydediliyor…' : 'Şifreyi güncelle'}</button>
            </div>
          )}
        />
      ) : (
        <div className="account-security-summary">
          <p role={changed ? 'status' : undefined}>
            {changed
              ? 'Şifreniz değiştirildi. Diğer cihazlardaki oturumlarınız kapatıldı.'
              : 'Şifrenizi değiştirdiğinizde diğer cihazlardaki oturumlarınız kapatılır.'}
          </p>
          <button type="button" className="btn-secondary" onClick={() => { setChanged(false); setEditing(true); }}>
            <KeyRound size={17} aria-hidden="true" /> Şifre değiştir
          </button>
        </div>
      )}
    </section>
  );
};
