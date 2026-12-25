const { getSetting, setSetting } = require('../../services/appSettingsService');

const SETTING_KEY = 'disabled_modules';
// Express yolları büyük/küçük harf ayırmaz; denetim de ayırmamalıdır.
const MODULE_PATHS = {
    leave: /^\/leave-requests(?:\/|$)/i,
    payroll: /^\/(?:admin\/)?documents(?:\/|$)/i
};
const OPTIONAL_MODULES = Object.keys(MODULE_PATHS);

const getDisabledModules = async (db) => {
    const saved = (await getSetting(db, SETTING_KEY)).split(',');
    return OPTIONAL_MODULES.filter(name => saved.includes(name));
};

const setDisabledModules = async (db, names) => {
    const disabled = OPTIONAL_MODULES.filter(name => names.includes(name));
    await setSetting(db, SETTING_KEY, disabled.join(','));
    return disabled;
};

// /api altında, modül route'larından önce bağlanır.
const createModuleGuard = db => async (req, res, next) => {
    try {
        const name = OPTIONAL_MODULES.find(key => MODULE_PATHS[key].test(req.path));
        if (!name || !(await getDisabledModules(db)).includes(name)) return next();
        return res.status(403).json({
            error: 'MODULE_DISABLED',
            message: 'Bu modül şirketiniz tarafından kapatılmıştır.'
        });
    } catch (error) {
        return next(error);
    }
};

module.exports = { OPTIONAL_MODULES, createModuleGuard, getDisabledModules, setDisabledModules };
