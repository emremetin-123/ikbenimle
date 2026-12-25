const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');

process.env.DB_TYPE = 'sqlite';
process.env.SEED_DEFAULT_USERS = 'false';
process.env.NODE_ENV = 'test';

const setupDb = require('../database');
const { runMigrations } = require('../migrations');
const { AppError } = require('../core/http');
const authRoutes = require('../routes/auth');
const adminRoutes = require('../routes/admin');
const { authenticateToken, setAuthDatabase } = require('../middleware/auth');
const { authorizeUpload } = require('../middleware/uploadAccess');
const { privateFileHandler } = require('../middleware/privateFiles');
const { assertLoginAllowed, recordLoginFailure } = require('../services/loginGuardService');

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const OLD_PASSWORD = 'TemporaryPass123!';
const NEW_PASSWORD = 'PersonalPass456!';

async function start(t) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-security-'));
    process.env.SQLITE_FILENAME = path.join(tempDir, 'test.sqlite');
    const db = await setupDb();
    await runMigrations(db);
    setAuthDatabase(db);

    const uploads = path.join(tempDir, 'uploads');
    for (const folder of ['documents', 'news']) fs.mkdirSync(path.join(uploads, folder), { recursive: true });
    fs.writeFileSync(path.join(uploads, 'documents', 'payroll.pdf'), 'gizli-bordro');
    fs.writeFileSync(path.join(uploads, 'news', 'news.png'), 'haber');

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use('/uploads', authenticateToken, authorizeUpload(db), privateFileHandler(uploads));
    app.use('/api', authRoutes(db));
    app.use('/api/admin', adminRoutes(db));
    app.get('/api/protected', authenticateToken, (_req, res) => res.json({ ok: true }));
    app.use((err, _req, res, _next) => {
        if (err instanceof AppError) return res.status(err.status).json({ error: err.code });
        return res.status(err.status || 500).json({ error: 'INTERNAL_SERVER_ERROR' });
    });
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const { port } = server.address();

    t.after(async () => {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    const addUser = async (employeeId, { role = 'employee', permissions = [], mustChange = 0 } = {}) => {
        const created = await db.run(
            `INSERT INTO users (employee_id, name, department, role, status, permissions, password_hash, must_change_password)
             VALUES (?, ?, 'IT', ?, 'active', ?, ?, ?)`,
            [employeeId, employeeId, role, JSON.stringify(permissions), await bcrypt.hash(OLD_PASSWORD, 4), mustChange]
        );
        return created.lastID;
    };
    const addSession = async (userId, label) => {
        const expiry = new Date(Date.now() + 3_600_000).toISOString();
        await db.run(
            `INSERT INTO auth_sessions (token_hash, csrf_hash, user_id, idle_expires_at, absolute_expires_at)
             VALUES (?, ?, ?, ?, ?)`,
            [hash(`${label}-token`), hash(`${label}-csrf`), userId, expiry, expiry]
        );
        return { token: `${label}-token`, csrf: `${label}-csrf` };
    };
    const call = (session, method, url, body) => fetch(`http://127.0.0.1:${port}${url}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(session ? {
                Cookie: `ikbenimle_session=${session.token}; ikbenimle_csrf=${session.csrf}`,
                'X-CSRF-Token': session.csrf
            } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });
    const login = (employeeId, password) => call(null, 'POST', '/api/login', { employee_id: employeeId, password });
    // fetch URL'yi normalleştirir; ham yol için http.request gerekir.
    const rawGet = (session, rawPath) => new Promise((resolve, reject) => {
        http.request({
            port, path: rawPath, headers: { Cookie: `ikbenimle_session=${session.token}` }
        }, res => {
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => resolve({ status: res.statusCode, body, accel: res.headers['x-accel-redirect'] }));
        }).on('error', reject).end();
    });
    return { db, addUser, addSession, call, login, rawGet };
}

const sessionFrom = response => {
    const cookies = response.headers.getSetCookie().join('; ');
    return {
        token: /ikbenimle_session=([^;]+)/.exec(cookies)?.[1],
        csrf: /ikbenimle_csrf=([^;]+)/.exec(cookies)?.[1]
    };
};

test('gecici parola degistirilmeden portal acilmaz; degisim oturumlari yeniler', async t => {
    const { db, addUser, call, login } = await start(t);
    const userId = await addUser('1001', { mustChange: 1 });

    const firstLogin = await login('1001', OLD_PASSWORD);
    assert.equal((await firstLogin.clone().json()).must_change_password, true);
    const session = sessionFrom(firstLogin);

    const blocked = await call(session, 'GET', '/api/protected');
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).error, 'PASSWORD_CHANGE_REQUIRED');
    assert.equal((await call(session, 'GET', '/uploads/news/news.png')).status, 403);
    assert.equal((await call(session, 'GET', '/api/session')).status, 200);

    const change = (current, next, as = session) => call(as, 'POST', '/api/change-password', {
        current_password: current, new_password: next
    });
    assert.equal((await change(OLD_PASSWORD, NEW_PASSWORD, { ...session, csrf: 'yanlis' })).status, 403);
    assert.equal((await change(OLD_PASSWORD, 'kisa')).status, 400);
    assert.equal((await change(OLD_PASSWORD, 'ş'.repeat(37))).status, 400);
    assert.equal((await (await change(OLD_PASSWORD, OLD_PASSWORD)).json()).error, 'PASSWORD_UNCHANGED');
    assert.equal((await (await change('yanlis-parola', NEW_PASSWORD)).json()).error, 'CURRENT_PASSWORD_INVALID');

    const changed = await change(OLD_PASSWORD, NEW_PASSWORD);
    assert.equal(changed.status, 200);
    assert.equal((await changed.clone().json()).must_change_password, false);
    const renewed = sessionFrom(changed);
    assert.equal((await call(session, 'GET', '/api/session')).status, 401);
    assert.equal((await call(renewed, 'GET', '/api/protected')).status, 200);

    assert.equal((await login('1001', OLD_PASSWORD)).status, 401);
    assert.equal((await login('1001', NEW_PASSWORD)).status, 200);
    const events = await db.all('SELECT event_type, metadata FROM security_audit_events WHERE user_id = ?', [userId]);
    assert.ok(events.some(event => event.event_type === 'password_changed'));
    assert.ok(events.some(event => event.event_type === 'password_change_failed'));
    assert.ok(!JSON.stringify(events).includes(NEW_PASSWORD));
});

test('acik oturumdan mevcut parola sinirsiz denenemez', async t => {
    const { addUser, addSession, call } = await start(t);
    const session = await addSession(await addUser('1002'), 'guess');
    const attempt = password => call(session, 'POST', '/api/change-password', {
        current_password: password, new_password: NEW_PASSWORD
    });
    for (let index = 0; index < 10; index += 1) assert.equal((await attempt(`tahmin-${index}`)).status, 400);
    assert.equal((await attempt(OLD_PASSWORD)).status, 429);
});

test('baskasinin belirledigi parola gecicidir, kendi parolasi degildir', async t => {
    const { db, addUser, addSession, call } = await start(t);
    const adminId = await addUser('9001', { role: 'admin' });
    const flag = async id => Number((await db.get('SELECT must_change_password AS value FROM users WHERE id = ?', [id])).value);

    const created = await call(await addSession(adminId, 'create'), 'POST', '/api/admin/users', {
        employee_id: '1003', name: 'Yeni Çalışan', department: 'IT', password: OLD_PASSWORD
    });
    assert.equal(created.status, 200);
    const { userId } = await created.json();
    assert.equal(await flag(userId), 1);

    await db.run('UPDATE users SET must_change_password = 0 WHERE id = ?', [userId]);
    const update = async (label, id, body) => call(
        await addSession(adminId, label), 'PUT', `/api/admin/users/${id}`, { department: 'IT', ...body }
    );
    const employee = { employee_id: '1003', name: 'Yeni Çalışan' };
    assert.equal((await update('rename', userId, employee)).status, 200);
    assert.equal(await flag(userId), 0);
    assert.equal((await update('reset', userId, { ...employee, password: NEW_PASSWORD })).status, 200);
    assert.equal(await flag(userId), 1);
    assert.equal((await update('self', adminId, {
        employee_id: '9001', name: 'Yönetici', role: 'admin', password: NEW_PASSWORD
    })).status, 200);
    assert.equal(await flag(adminId), 0);
});

test('kullanici yoneticisi sistem yoneticisini pasiflestiremez', async t => {
    const { db, addUser, addSession, call } = await start(t);
    const adminId = await addUser('9001', { role: 'admin' });
    const secondAdminId = await addUser('9002', { role: 'admin' });
    const employeeId = await addUser('1004');
    const manager = await addSession(await addUser('1005', { permissions: ['manage_users'] }), 'manager');
    const admin = await addSession(adminId, 'admin');
    const status = async id => (await db.get('SELECT status FROM users WHERE id = ?', [id])).status;

    assert.equal((await call(manager, 'DELETE', `/api/admin/users/${adminId}`)).status, 403);
    assert.equal(await status(adminId), 'active');
    assert.equal((await call(admin, 'GET', '/api/session')).status, 200);
    assert.equal((await call(manager, 'DELETE', `/api/admin/users/${employeeId}`)).status, 200);
    assert.equal(await status(employeeId), 'passive');
    assert.equal((await call(manager, 'DELETE', '/api/admin/users/999999')).status, 404);
    assert.equal((await call(admin, 'DELETE', `/api/admin/users/${secondAdminId}`)).status, 200);
});

test('ortak sirket IPsindeki birkac hatali parola diger calisanlari kilitlemez', async t => {
    const { db } = await start(t);
    const previous = process.env.LOGIN_IP_RATE_LIMIT_15M;
    process.env.LOGIN_IP_RATE_LIMIT_15M = '50';
    t.after(() => {
        if (previous === undefined) delete process.env.LOGIN_IP_RATE_LIMIT_15M;
        else process.env.LOGIN_IP_RATE_LIMIT_15M = previous;
    });
    const req = { ip: '192.0.2.50', socket: {} };
    const fail = async index => recordLoginFailure(db, (await assertLoginAllowed(db, req, `calisan-${index}`)).keys);

    for (let index = 0; index < 49; index += 1) await fail(index);
    assert.equal((await assertLoginAllowed(db, req, 'baska-calisan')).allowed, true);
    await fail(49);
    assert.equal((await assertLoginAllowed(db, req, 'baska-calisan')).allowed, false);
});

test('dosya yetkisi ust dizin gecisleriyle atlatilamaz', async t => {
    const { db, addUser, addSession, rawGet } = await start(t);
    const ownerId = await addUser('1006');
    await db.run(
        'INSERT INTO documents (user_id, title, file_path) VALUES (?, ?, ?)',
        [ownerId, 'Bordro', '/uploads/documents/payroll.pdf']
    );
    const owner = await addSession(ownerId, 'owner');
    const intruder = await addSession(await addUser('1007'), 'intruder');
    const previous = process.env.X_ACCEL_REDIRECT_ENABLED;
    t.after(() => {
        if (previous === undefined) delete process.env.X_ACCEL_REDIRECT_ENABLED;
        else process.env.X_ACCEL_REDIRECT_ENABLED = previous;
    });

    for (const accel of ['false', 'true']) {
        process.env.X_ACCEL_REDIRECT_ENABLED = accel;
        assert.equal((await rawGet(owner, '/uploads/documents/payroll.pdf')).status, 200);
        assert.equal((await rawGet(intruder, '/uploads/news/news.png')).status, 200);
        assert.equal((await rawGet(intruder, '/uploads/documents/payroll.pdf')).status, 403);
        for (const attack of [
            '/uploads/news/../documents/payroll.pdf',
            '/uploads/news/%2e%2e/documents/payroll.pdf',
            '/uploads/news/..%2fdocuments/payroll.pdf',
            '/uploads/news/..%5cdocuments%5cpayroll.pdf',
            '/uploads/news/..\\documents\\payroll.pdf',
            '/uploads//documents/payroll.pdf',
            '/uploads/%zz'
        ]) {
            const response = await rawGet(intruder, attack);
            assert.equal(response.status, 400, `${accel} ${attack}`);
            assert.equal(response.accel, undefined);
            assert.doesNotMatch(response.body, /gizli-bordro/);
        }
    }
});
