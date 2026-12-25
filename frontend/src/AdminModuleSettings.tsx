import { useState } from 'react';
import {
    Banknote, Blocks, BookOpen, Briefcase, BusFront, CalendarCheck, ClipboardList, CloudSun, FileText,
    HeartPulse, HelpCircle, Layers3, ListTodo, Megaphone, MessageSquare, Newspaper, Users, Utensils, type LucideIcon,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useAppFeedback } from './components/AppFeedback';
import { ModulePageHeader } from './components/ModulePageHeader';
import { MODULES } from './modules';
import { api } from './services/api';
import type { OptionalModule } from './types';

const GROUPS: { title: string; tone: 'violet' | 'teal' | 'coral'; items: [OptionalModule, LucideIcon][] }[] = [
    {
        title: 'İletişim',
        tone: 'violet',
        items: [['announcements', Megaphone], ['news', Newspaper], ['knowledge', HelpCircle], ['directory', Users]],
    },
    {
        title: 'Talep ve belgeler',
        tone: 'teal',
        items: [['leave', CalendarCheck], ['payroll', Banknote], ['document_requests', FileText]],
    },
    {
        title: 'Gelişim ve kariyer',
        tone: 'violet',
        items: [['education', BookOpen], ['polyvalence', Layers3], ['careers', Briefcase]],
    },
    {
        title: 'Çalışan görüşleri',
        tone: 'coral',
        items: [['feedback', MessageSquare], ['surveys', ClipboardList], ['mood', HeartPulse]],
    },
    {
        title: 'Günlük yaşam',
        tone: 'teal',
        items: [['meals', Utensils], ['service_routes', BusFront], ['reminders', ListTodo], ['weather', CloudSun]],
    },
];

export const AdminModuleSettings = () => {
    const { user, touchSession } = useAuth();
    const feedback = useAppFeedback();
    const [disabled, setDisabled] = useState<OptionalModule[]>(user?.disabled_modules ?? []);
    const [savingId, setSavingId] = useState<OptionalModule | null>(null);
    const saving = savingId !== null;

    const toggle = async (id: OptionalModule, title: string, enabled: boolean) => {
        if (saving) return;
        const previous = disabled;
        const next = enabled ? disabled.filter(item => item !== id) : [...disabled, id];
        setDisabled(next);
        setSavingId(id);
        try {
            const saved = await api.put<{ disabled_modules: OptionalModule[] }>('/api/admin/module-settings', { disabled_modules: next });
            setDisabled(saved.disabled_modules);
            await touchSession();
            feedback.notifySuccess(`${title} ${enabled ? 'açıldı' : 'kapatıldı'}.`);
        } catch (error) {
            setDisabled(previous);
            feedback.notifyError(error instanceof Error ? error.message : 'Modül ayarı kaydedilemedi.');
        } finally {
            setSavingId(null);
        }
    };

    return (
        <div className="module-settings-page">
            <ModulePageHeader
                title="Modüller"
                description="Şirketinizin kullanacağı modülleri seçin."
                icon={<Blocks size={24} />}
                tone="violet"
            />
            <div className="module-settings-groups" aria-busy={saving}>
                {GROUPS.map(group => (
                    <section key={group.title} className={`module-settings-group module-settings-group--${group.tone}`}>
                        <h2>{group.title}</h2>
                        <ul>
                            {group.items.map(([id, Icon]) => {
                                const { title, description } = MODULES.find(item => item.id === id)!;
                                const enabled = !disabled.includes(id);
                                return (
                                    <li key={id}>
                                        <label className={`module-settings-row${enabled ? '' : ' is-off'}${savingId === id ? ' is-saving' : ''}`}>
                                            <span className="module-settings-icon" aria-hidden="true"><Icon size={21} /></span>
                                            <span className="module-settings-copy">
                                                <strong>{title}</strong>
                                                <small id={`module-${id}-description`}>{description}</small>
                                            </span>
                                            <input
                                                type="checkbox"
                                                role="switch"
                                                aria-label={title}
                                                aria-describedby={`module-${id}-description`}
                                                checked={enabled}
                                                aria-disabled={saving}
                                                onChange={event => void toggle(id, title, event.target.checked)}
                                            />
                                        </label>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                ))}
            </div>
        </div>
    );
};
