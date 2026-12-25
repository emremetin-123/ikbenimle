const {
    SESSION_COOKIE_NAME,
    loadSession,
    csrfMatches,
    clearSessionCookies
} = require('../services/sessionService');

let authDb = null;

const setAuthDatabase = (db) => {
    authDb = db;
};

const isMutation = (method) => !['GET', 'HEAD', 'OPTIONS'].includes(String(method || '').toUpperCase());

const createAuthenticator = ({ allowPendingPasswordChange }) => async (req, res, next) => {
    if (!authDb) return res.status(503).json({ error: 'AUTH_NOT_READY' });

    try {
        const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
        const session = await loadSession(authDb, rawToken, req);
        if (!session) {
            clearSessionCookies(res);
            return res.status(401).json({ error: 'SESSION_EXPIRED' });
        }

        req.user = session.user;
        if (req.auditStart) await req.auditStart(req.user);

        if (isMutation(req.method)) {
            const csrfToken = req.get('x-csrf-token');
            if (!csrfMatches(session, csrfToken)) {
                return res.status(403).json({ error: 'CSRF_VALIDATION_FAILED' });
            }
        }

        if (req.user.must_change_password && !allowPendingPasswordChange) {
            return res.status(403).json({
                error: 'PASSWORD_CHANGE_REQUIRED',
                message: 'Devam etmek için parolanızı değiştirmelisiniz.'
            });
        }

        req.authSessionId = session.sessionId;
        req.authSession = session;
        req.sessionToken = rawToken;
        next();
    } catch (error) {
        next(error);
    }
};

const authenticateToken = createAuthenticator({ allowPendingPasswordChange: false });
// Yalnız oturum yaşam döngüsü ve parola değiştirme route'ları içindir.
const authenticatePendingSession = createAuthenticator({ allowPendingPasswordChange: true });

const isAdmin = (req, res, next) => {
    if (req.user?.role === 'admin') return next();
    return res.status(403).json({ error: 'ADMIN_ACCESS_REQUIRED' });
};

const getPermissions = (user) => {
    if (Array.isArray(user?.permissions)) return user.permissions;
    try {
        const parsed = JSON.parse(user?.permissions || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const hasAdminPanelAccess = (user) => {
    const permissions = getPermissions(user);
    return user?.role === 'admin' || permissions.some((permission) => permission.startsWith('manage_'));
};

const requirePermission = (permission) => (req, res, next) => {
    const permissions = getPermissions(req.user);
    if (req.user?.role === 'admin' || permissions.includes(permission)) return next();
    return res.status(403).json({ error: 'PERMISSION_REQUIRED', permission });
};

module.exports = {
    authenticateToken,
    authenticatePendingSession,
    isAdmin,
    requirePermission,
    hasAdminPanelAccess,
    setAuthDatabase
};
