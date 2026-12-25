import { useState } from 'react';
import { Blocks, Save } from 'lucide-react';
import { useAuth } from './AuthContext';
import { api } from './services/api';
import type { OptionalModule } from './types';

const MODULES: { id: OptionalModule; title: string; description: string }[] = [
    {
        id: 'leave',
        title: 'İzin Talebi',
        description: 'Talepler onay için bağlı ERP uygulamasına iletilir; portalda onay ekranı yoktur. ERP bağlantınız yoksa kapatın.',
    },
    {
        id: 'payroll',
        title: 'Bordro',
        description: 'Çalışanların bordrolarını görmesi ve İK’nın bordro yüklemesi. Belge talepleri açık kalır.',
    },
];

export const AdminModuleSettings = () => {
    const { user, touchSession } = useAuth();
    const [disabled, setDisabled] = useState<OptionalModule[]>(user?.disabled_modules ?? []);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState('');

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        setSaving(true);
        setMessage('');
        try {
            await api.put('/api/admin/module-settings', { disabled_modules: disabled });
            await touchSession();
            setMessage('Modül ayarları kaydedildi.');
        } catch (error) {
            setMessage(error instanceof Error ? error.message : 'Modül ayarları kaydedilemedi.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="premium-card ai-settings-card">
            <div className="ai-settings-heading">
                <Blocks size={24} color="var(--primary)" />
                <h2>Modüller</h2>
            </div>
            <form onSubmit={save} className="ai-settings-form">
                <small className="ai-settings-help">
                    Kapatılan modül yöneticiler dahil herkes için gizlenir. Kayıtlar silinmez; yeniden açınca geri gelir.
                </small>
                {MODULES.map(module => (
                    <label key={module.id} className="ai-settings-toggle">
                        <input
                            type="checkbox"
                            checked={!disabled.includes(module.id)}
                            onChange={event => setDisabled(current => event.target.checked
                                ? current.filter(id => id !== module.id)
                                : [...current, module.id])}
                        />
                        <div>
                            <div className="ai-settings-toggle-title">{module.title}</div>
                            <small className="ai-settings-help">{module.description}</small>
                        </div>
                    </label>
                ))}
                {message && <div className="ai-settings-message" role="status">{message}</div>}
                <button type="submit" className="btn-primary ai-settings-submit" disabled={saving}>
                    <Save size={17} /> {saving ? 'Kaydediliyor...' : 'Kaydet'}
                </button>
            </form>
        </div>
    );
};
