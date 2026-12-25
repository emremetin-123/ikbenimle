const { getSetting, setSetting } = require('../../services/appSettingsService');

const SETTING_KEY = 'disabled_modules';
// Express yolları büyük/küçük harf ayırmaz; denetim de ayırmamalıdır.
const under = segments => new RegExp(`^/(?:admin/)?(?:${segments})(?:/|$)`, 'i');
// Yeni bir modül route'u eklendiğinde bu haritaya ve frontend/src/modules.ts dosyasına eklenir.
// Sertifika doğrulama (/certificates) kurum dışından da kullanıldığı için kapatılmaz.
const MODULE_PATHS = {
    leave: under('leave-requests'),
    payroll: under('documents|document-user-options'),
    document_requests: under('document-requests|document-request-types'),
    education: under('videos?|lesson|assignment|all-videos|assign|assignments|assignment-user-filters|assignment-user-options|stats|polyvalence/admin/gaps/assign-training'),
    announcements: under('announcements'),
    news: under('news'),
    feedback: under('feedback'),
    surveys: under('surveys'),
    mood: under('mood-check'),
    careers: under('careers'),
    knowledge: under('knowledge'),
    meals: under('meal-menu'),
    service_routes: under('service-routes'),
    polyvalence: under('polyvalence'),
    directory: under('directory'),
    reminders: under('reminders'),
    weather: under('weather')
};
const OPTIONAL_MODULES = Object.keys(MODULE_PATHS);

const getDisabledModules = async (db) => {
    const saved = (await getSetting(db, SETTING_KEY)).split(',');
    return OPTIONAL_MODULES.filter(name => saved.includes(name));
};

const isModuleDisabled = async (db, name) => (await getDisabledModules(db)).includes(name);

const setDisabledModules = async (db, names) => {
    const disabled = OPTIONAL_MODULES.filter(name => names.includes(name));
    await setSetting(db, SETTING_KEY, disabled.join(','));
    return disabled;
};

// /api altında, modül route'larından önce bağlanır.
const createModuleGuard = db => async (req, res, next) => {
    try {
        // Belge route'ları /api/personal-info altında da yayındadır.
        const path = req.path.replace(/^\/personal-info(?=\/)/i, '');
        const names = OPTIONAL_MODULES.filter(key => MODULE_PATHS[key].test(path));
        if (!names.length) return next();
        const disabled = await getDisabledModules(db);
        if (!names.some(name => disabled.includes(name))) return next();
        return res.status(403).json({
            error: 'MODULE_DISABLED',
            message: 'Bu modül şirketiniz tarafından kapatılmıştır.'
        });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    OPTIONAL_MODULES,
    createModuleGuard,
    getDisabledModules,
    isModuleDisabled,
    setDisabledModules
};
