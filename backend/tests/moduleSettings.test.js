const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');

process.env.DB_TYPE = 'sqlite';
process.env.NODE_ENV = 'test';

const setupDb = require('../database');
const { runMigrations } = require('../migrations');
const { setAuthDatabase } = require('../middleware/auth');
const { OPTIONAL_MODULES, createModuleGuard } = require('../modules/settings/moduleSettingsService');
const { buildPayload } = require('../services/notificationTemplateService');
const { buildChatbotContext } = require('../services/chatbotContextService');

const hash = value => crypto.createHash('sha256').update(value).digest('hex');

test('kapatilan modul menude ve APIde kapanir, kayitlar korunur', async t => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'module-settings-'));
    process.env.SQLITE_FILENAME = path.join(tempDir, 'test.sqlite');
    const db = await setupDb();
    await runMigrations(db);
    setAuthDatabase(db);
    const app = express();
    app.use(cookieParser(), express.json());
    app.use('/api', createModuleGuard(db));
    app.use('/api', require('../routes/auth')(db));
    app.use('/api/admin', require('../routes/admin')(db));
    app.use('/api/personal-info', require('../routes/personalInfo')(db));
    app.use('/api', require('../routes/personalInfo')(db));
    app.use('/api/leave-requests', require('../routes/leave')(db));
    app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.code || err.message }));
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    t.after(async () => {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    const users = {};
    for (const role of ['admin', 'employee']) {
        const { lastID } = await db.run(
            "INSERT INTO users (employee_id, name, department, role, status, permissions) VALUES (?, ?, 'IT', ?, 'active', '[]')",
            [role, role, role]
        );
        const expiry = new Date(Date.now() + 3_600_000).toISOString();
        await db.run(
            'INSERT INTO auth_sessions (token_hash, csrf_hash, user_id, idle_expires_at, absolute_expires_at) VALUES (?, ?, ?, ?, ?)',
            [hash(`${role}-token`), hash(`${role}-csrf`), lastID, expiry, expiry]
        );
        users[role] = lastID;
    }
    const call = async (role, method, url, body) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, {
            method,
            headers: {
                'Content-Type': 'application/json',
                Cookie: `ikbenimle_session=${role}-token; ikbenimle_csrf=${role}-csrf`,
                'X-CSRF-Token': `${role}-csrf`
            },
            body: body && JSON.stringify(body)
        });
        return { status: response.status, body: await response.json() };
    };
    const save = (role, disabled) => call(role, 'PUT', '/admin/module-settings', { disabled_modules: disabled });

    const request = {
        leave_type: 'YILLIK İZİN', duration_type: 'Gün',
        start_datetime: '2026-11-02T08:00', end_datetime: '2026-11-03T17:00', return_datetime: '2026-11-04T08:00'
    };
    assert.equal((await call('employee', 'POST', '/leave-requests', request)).status, 201);
    assert.deepEqual((await call('employee', 'GET', '/session')).body.disabled_modules, []);

    assert.equal((await save('employee', ['leave'])).status, 403);
    assert.equal((await save('admin', ['users'])).status, 400);
    assert.equal((await save('admin', ['payroll', 'leave'])).status, 200);
    assert.deepEqual((await call('employee', 'GET', '/session')).body.disabled_modules, ['leave', 'payroll']);

    for (const [role, method, url] of [
        ['employee', 'GET', '/leave-requests'], ['employee', 'POST', '/Leave-Requests/'],
        ['admin', 'GET', '/leave-requests/admin'], ['employee', 'GET', '/documents'], ['admin', 'POST', '/admin/documents'],
        ['employee', 'GET', '/personal-info/documents'], ['admin', 'POST', '/Personal-Info/admin/documents']
    ]) {
        const blocked = await call(role, method, url, method === 'POST' ? request : undefined);
        assert.equal(blocked.status, 403, url);
        assert.equal(blocked.body.error, 'MODULE_DISABLED', url);
    }
    assert.equal((await call('employee', 'GET', '/document-requests')).status, 200);
    assert.equal((await call('admin', 'GET', '/admin/document-requests')).status, 200);
    assert.deepEqual((await buildChatbotContext(db, { id: users.employee })).leaveRequests, []);

    // Her modül kendi adreslerini kapatır, diğerlerininkini kapatmaz.
    const samples = {
        leave: ['/leave-requests/balance'],
        payroll: ['/documents', '/admin/document-user-options'],
        document_requests: ['/document-requests', '/admin/document-request-types'],
        education: ['/videos/summary', '/video/1', '/lesson/1/watch', '/assignment/1/certificate.pdf', '/admin/all-videos',
            '/admin/video/1', '/admin/assign', '/admin/assignments/1', '/admin/assignment-user-options', '/admin/stats/options',
            '/polyvalence/admin/gaps/assign-training'],
        announcements: ['/announcements/home-preview', '/admin/announcements'],
        news: ['/news/home-preview', '/admin/news/1'],
        feedback: ['/feedback/mine', '/admin/feedback'],
        surveys: ['/surveys', '/admin/surveys'],
        mood: ['/mood-check/today', '/mood-check/admin'],
        careers: ['/careers/jobs', '/careers/admin/jobs'],
        knowledge: ['/knowledge/categories', '/admin/knowledge/items'],
        meals: ['/meal-menu/today', '/admin/meal-menu'],
        service_routes: ['/service-routes', '/admin/service-routes'],
        polyvalence: ['/polyvalence/my-tasks', '/polyvalence/admin/periods'],
        directory: ['/directory', '/directory/birthdays/today'],
        reminders: ['/reminders'],
        weather: ['/weather/today']
    };
    assert.deepEqual(Object.keys(samples).sort(), [...OPTIONAL_MODULES].sort());
    const guard = createModuleGuard(db);
    const isBlocked = async url => {
        let blocked = false;
        const res = { status: () => ({ json: () => { blocked = true; } }) };
        await guard({ path: url }, res, () => {});
        return blocked;
    };
    for (const name of OPTIONAL_MODULES) {
        assert.equal((await save('admin', [name])).status, 200);
        for (const [owner, urls] of Object.entries(samples)) {
            for (const url of urls) {
                const expected = owner === name || (name === 'polyvalence' && url.startsWith('/polyvalence/'));
                assert.equal(await isBlocked(url), expected, `${name} kapali: ${url}`);
            }
        }
    }
    assert.equal((await save('admin', OPTIONAL_MODULES)).status, 200);
    for (const url of ['/session', '/logout', '/user/profile', '/personal-info', '/personal-info/photo', '/admin/users',
        '/admin/module-settings', '/admin/ai-settings', '/admin/audit-logs', '/notifications/admin/stats',
        '/certificates/REF/verify', '/integrations/v1/employees/sync', '/chatbot/settings']) {
        assert.equal(await isBlocked(url), false, url);
    }
    assert.equal((await buildPayload(db, 'announcement_created', {}, { force: true })).enabled, false);
    assert.deepEqual((await buildChatbotContext(db, { id: users.employee })).directory, []);

    assert.equal((await save('admin', [])).status, 200);
    assert.equal((await buildPayload(db, 'announcement_created')).enabled, true);
    assert.equal((await call('employee', 'GET', '/leave-requests')).body.items.length, 1);
});
