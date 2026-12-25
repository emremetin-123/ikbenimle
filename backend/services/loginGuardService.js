const crypto = require('node:crypto');

const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 30 * 60 * 1000;
const MAX_FAILURES = 10;
// Çalışanlar çoğunlukla aynı şirket IP'sini paylaşır. IP eşiği hesap eşiğiyle
// aynı olursa birkaç hatalı parola bütün iş yerinin girişini kilitler.
const maxIpFailures = () => Number(process.env.LOGIN_IP_RATE_LIMIT_15M || 500);

const hash = (value) => crypto.createHash('sha256')
    .update(String(value || '').trim().toLowerCase())
    .digest('hex');

const keysFor = (req, employeeId) => ({
    account: hash(`account:${employeeId}`),
    ip: hash(`ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`)
});

const getGuard = (db, keyHash) => db.get(
    `SELECT key_hash, failed_count, window_started_at, locked_until
     FROM auth_login_guards WHERE key_hash = ?`,
    [keyHash]
);

const isLocked = (guard, now = Date.now()) => Boolean(
    guard?.locked_until && new Date(guard.locked_until).getTime() > now
);

const assertLoginAllowed = async (db, req, employeeId) => {
    const keys = keysFor(req, employeeId);
    const [accountGuard, ipGuard] = await Promise.all([
        getGuard(db, keys.account),
        getGuard(db, keys.ip)
    ]);
    return {
        allowed: !isLocked(accountGuard) && !isLocked(ipGuard),
        keys
    };
};

const recordFailureForKey = async (db, keyHash, guardType, now, maxFailures = MAX_FAILURES) => {
    const nowIso = new Date(now).toISOString();
    const windowBoundary = new Date(now - WINDOW_MS).toISOString();
    const lockedUntil = new Date(now + LOCK_MS).toISOString();
    // ELSE dalındaki kolon PostgreSQL'e parametrenin tipini bildirir. Eski değer ya
    // geçmişte kalmıştır ya da hâlâ geçerli bir kilittir.
    await db.run(
        `INSERT INTO auth_login_guards
            (key_hash, guard_type, failed_count, window_started_at, locked_until)
         VALUES (?, ?, 1, ?, NULL)
         ON CONFLICT(key_hash) DO UPDATE SET
            guard_type = excluded.guard_type,
            failed_count = CASE
                WHEN auth_login_guards.window_started_at >= ?
                THEN auth_login_guards.failed_count + 1 ELSE 1 END,
            window_started_at = CASE
                WHEN auth_login_guards.window_started_at >= ?
                THEN auth_login_guards.window_started_at ELSE ? END,
            locked_until = CASE
                WHEN (CASE
                    WHEN auth_login_guards.window_started_at >= ?
                    THEN auth_login_guards.failed_count + 1 ELSE 1 END) >= ?
                THEN ? ELSE auth_login_guards.locked_until END,
            updated_at = CURRENT_TIMESTAMP`,
        [
            keyHash, guardType, nowIso,
            windowBoundary, windowBoundary, nowIso,
            windowBoundary, maxFailures, lockedUntil
        ]
    );
};

const recordLoginFailure = async (db, keys) => {
    const now = Date.now();
    await db.transaction(async tx => {
        await recordFailureForKey(tx, keys.account, 'account', now);
        await recordFailureForKey(tx, keys.ip, 'ip', now, maxIpFailures());
    });
};

// Açık bırakılmış bir oturumdan mevcut parolanın denenerek bulunmasını sınırlar.
const passwordChangeKey = (userId) => hash(`password-change:${userId}`);
const isPasswordChangeLocked = async (db, userId) => isLocked(await getGuard(db, passwordChangeKey(userId)));
const recordPasswordChangeFailure = (db, userId) => (
    recordFailureForKey(db, passwordChangeKey(userId), 'password', Date.now())
);
const clearPasswordChangeGuard = (db, userId) => db.run(
    'DELETE FROM auth_login_guards WHERE key_hash = ?',
    [passwordChangeKey(userId)]
);

const clearLoginGuard = (db, keys) => db.run(
    'DELETE FROM auth_login_guards WHERE key_hash IN (?, ?)',
    [keys.account, keys.ip]
);

const clearAccountLoginGuard = (db, keys) => db.run(
    'DELETE FROM auth_login_guards WHERE key_hash = ?',
    [keys.account]
);

module.exports = {
    assertLoginAllowed,
    recordLoginFailure,
    clearLoginGuard,
    clearAccountLoginGuard,
    isPasswordChangeLocked,
    recordPasswordChangeFailure,
    clearPasswordChangeGuard,
    constants: { WINDOW_MS, LOCK_MS, MAX_FAILURES }
};
