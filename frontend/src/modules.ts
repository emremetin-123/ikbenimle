import type { OptionalModule } from './types';

type ModuleOwner = { disabled_modules?: OptionalModule[] } | null;

// Backend karşılığı: backend/modules/settings/moduleSettingsService.js
export const MODULES: { id: OptionalModule; title: string; description: string }[] = [
    { id: 'announcements', title: 'Duyurular', description: 'Duyuru sayfası, ana sayfa listesi ve yeni duyuru bildirimleri.' },
    { id: 'news', title: 'Şirket Haberleri', description: 'Ana sayfadaki haberler ve haber yönetimi.' },
    { id: 'education', title: 'Eğitimler', description: 'Eğitim, sınav, atama, rozet ve raporlar.' },
    { id: 'polyvalence', title: 'Polivalans', description: 'Beceri değerlendirmeleri, raporlar ve otomatik dönemler.' },
    { id: 'leave', title: 'İzin Talebi', description: 'Onay ERP’de yapılır. ERP bağlantınız yoksa kapatın.' },
    { id: 'payroll', title: 'Bordro', description: 'Çalışanların bordrolarını görmesi ve İK’nın bordro yüklemesi.' },
    { id: 'document_requests', title: 'Belge Talepleri', description: 'Çalışanların belge istemesi ve İK’nın yanıtlaması.' },
    { id: 'feedback', title: 'Öneri ve Şikayet', description: 'Çalışan bildirimleri ve değerlendirme süreci.' },
    { id: 'surveys', title: 'Anketler', description: 'Anket oluşturma, yanıtlama ve sonuçlar.' },
    { id: 'mood', title: 'Duygu Durumu', description: 'Ana sayfadaki günlük soru ve duygu analizi.' },
    { id: 'careers', title: 'Kariyer', description: 'Şirket içi ilanlar ve başvurular.' },
    { id: 'knowledge', title: 'Bilgi Portalı', description: 'Sık sorulan sorular ve şirket bilgileri.' },
    { id: 'meals', title: 'Yemek Menüsü', description: 'Günlük menü ve yemek değerlendirmesi.' },
    { id: 'service_routes', title: 'Servis Güzergahları', description: 'Servis hatları, duraklar ve harita.' },
    { id: 'directory', title: 'Şirket Rehberi', description: 'Çalışan rehberi, bugün doğanlar ve doğum günü bildirimi.' },
    { id: 'reminders', title: 'Hatırlatmalar', description: 'Çalışanın ana sayfadaki kişisel notları.' },
    { id: 'weather', title: 'Hava Durumu', description: 'Ana sayfadaki hava durumu bilgisi.' },
];

// Sayfa, listedeki modüllerin tümü kapalıysa kapanır.
const PAGE_MODULES: Record<string, OptionalModule[]> = {
    izinler: ['leave'],
    belgelerim: ['payroll', 'document_requests'],
    egitimler: ['education'],
    duyurular: ['announcements'],
    'oneri-sikayet': ['feedback'],
    rehber: ['directory'],
    kariyer: ['careers'],
    'bilgi-portali': ['knowledge'],
    anketler: ['surveys'],
    'servis-guzergahlari': ['service_routes'],
    polivalans: ['polyvalence'],
    'moduller/egitimler': ['education'],
    'moduller/duyurular': ['announcements'],
    'moduller/haberler': ['news'],
    'moduller/belgeler': ['payroll', 'document_requests'],
    'moduller/geribildirim': ['feedback'],
    'moduller/kariyer': ['careers'],
    'moduller/bilgi-portali': ['knowledge'],
    'moduller/anketler': ['surveys'],
    'moduller/yemek-menusu': ['meals'],
    'moduller/servis-guzergahlari': ['service_routes'],
    'moduller/duygu-analizi': ['mood'],
    'moduller/polivalans': ['polyvalence'],
};

export const isModuleEnabled = (user: ModuleOwner, id: OptionalModule) => !user?.disabled_modules?.includes(id);

export const isPageEnabled = (user: ModuleOwner, path: string) => {
    const [first, second] = path.split('?')[0].replace(/^\/employee\//, '').split('/');
    const modules = PAGE_MODULES[first === 'moduller' ? `${first}/${second}` : first];
    return !modules || modules.some(id => isModuleEnabled(user, id));
};
