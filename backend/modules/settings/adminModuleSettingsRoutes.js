const express = require('express');
const { z } = require('zod');
const { authenticateToken, isAdmin } = require('../../middleware/auth');
const { asyncHandler } = require('../../core/http');
const { validate } = require('../../core/validation');
const { OPTIONAL_MODULES, getDisabledModules, setDisabledModules } = require('./moduleSettingsService');

const moduleSettingsBodySchema = z.object({
    disabled_modules: z.array(z.enum(OPTIONAL_MODULES)).max(OPTIONAL_MODULES.length)
}).strict();

module.exports = function createAdminModuleSettingsRoutes(db) {
    const router = express.Router();

    router.get('/module-settings', authenticateToken, isAdmin, asyncHandler(async (_req, res) => {
        res.json({ disabled_modules: await getDisabledModules(db) });
    }));
    router.put(
        '/module-settings',
        authenticateToken,
        isAdmin,
        validate({ body: moduleSettingsBodySchema }),
        asyncHandler(async (req, res) => {
            res.json({ disabled_modules: await setDisabledModules(db, req.body.disabled_modules) });
        })
    );

    return router;
};
