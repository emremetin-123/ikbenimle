const bcrypt = require('bcryptjs');
const { AppError } = require('../../core/http');
const { getDisabledModules } = require('../settings/moduleSettingsService');
const {
    assertLoginAllowed,
    recordLoginFailure,
    clearAccountLoginGuard,
    isPasswordChangeLocked,
    recordPasswordChangeFailure,
    clearPasswordChangeGuard
} = require('../../services/loginGuardService');
const {
    audit,
    createSession,
    revokeSession,
    revokeAllSessions,
    clearSessionCookies,
    getSessionPolicy
} = require('../../services/sessionService');

const publicUser = (user, session, disabledModules) => ({
    id: user.id,
    role: user.role,
    name: user.name,
    employee_id: user.employee_id,
    department: user.department,
    position: user.position,
    manager_id: user.manager_id,
    status: user.status || 'active',
    permissions: user.permissions,
    photo_url: user.photo_path || user.photo_url || null,
    must_change_password: Boolean(Number(user.must_change_password)),
    disabled_modules: disabledModules,
    session_policy: getSessionPolicy(session)
});

const authenticationError = () => new AppError(
    401,
    'AUTHENTICATION_FAILED',
    'Kullanıcı bilgileri doğrulanamadı.'
);

function createAuthService(db, repository) {
    const describeUser = async (user, session) => publicUser(user, session, await getDisabledModules(db));

    return {
        async login({ employeeId, password, req, res }) {
            const guard = await assertLoginAllowed(db, req, employeeId);
            if (!guard.allowed) {
                await audit(db, req, 'login_failed', false, null, {
                    reason: 'guard_rejected'
                });
                throw authenticationError();
            }
            const user = await repository.findByEmployeeId(employeeId);
            const validPassword = user && typeof user.password_hash === 'string' && user.password_hash
                ? await bcrypt.compare(password, user.password_hash)
                : false;
            if (!user || !validPassword || user.status === 'passive') {
                await recordLoginFailure(db, guard.keys);
                await audit(db, req, 'login_failed', false, user?.id || null, {
                    reason: user?.status === 'passive'
                        ? 'inactive'
                        : 'invalid_credentials'
                });
                throw authenticationError();
            }
            await clearAccountLoginGuard(db, guard.keys);
            const session = await createSession(db, user, req, res);
            return describeUser(user, session);
        },
        async changePassword({ currentPassword, newPassword, req, res }) {
            const { user } = req;
            const reject = async (error, reason) => {
                await audit(db, req, 'password_change_failed', false, user.id, { reason });
                throw error;
            };
            if (await isPasswordChangeLocked(db, user.id)) {
                await reject(new AppError(
                    429,
                    'TOO_MANY_ATTEMPTS',
                    'Çok fazla hatalı deneme yapıldı. Lütfen daha sonra tekrar deneyin.'
                ), 'guard_rejected');
            }
            const previousHash = (await repository.findPasswordHash(user.id))?.password_hash;
            if (!previousHash || !await bcrypt.compare(currentPassword, previousHash)) {
                await recordPasswordChangeFailure(db, user.id);
                await reject(new AppError(
                    400,
                    'CURRENT_PASSWORD_INVALID',
                    'Mevcut parolanız doğrulanamadı.'
                ), 'invalid_current_password');
            }
            if (currentPassword === newPassword) {
                throw new AppError(
                    400,
                    'PASSWORD_UNCHANGED',
                    'Yeni parola mevcut paroladan farklı olmalıdır.'
                );
            }
            const nextHash = await bcrypt.hash(newPassword, 10);
            // Parola, eski oturumların iptali ve yeni oturum birlikte yazılır.
            const session = await createSession(db, user, req, res, {
                eventType: 'password_changed',
                beforeCreate: async (tx) => {
                    if (!await repository.replacePassword(tx, user.id, previousHash, nextHash)) {
                        throw new AppError(
                            409,
                            'PASSWORD_CHANGE_CONFLICT',
                            'Parolanız bu sırada değiştirildi. Yeniden giriş yapın.'
                        );
                    }
                }
            });
            await clearPasswordChangeGuard(db, user.id);
            return describeUser({ ...user, must_change_password: false }, session);
        },
        async logout(req, res) {
            await revokeSession(db, req.sessionToken, req, req.user.id);
            clearSessionCookies(res);
        },
        async logoutAll(req, res) {
            await revokeAllSessions(db, req.user.id, req);
            clearSessionCookies(res);
        },
        getSession(user, session) {
            return describeUser(user, session);
        }
    };
}

module.exports = { createAuthService };
