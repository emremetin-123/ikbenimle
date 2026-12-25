const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const execFileAsync = promisify(require('node:child_process').execFile);

process.env.DB_TYPE = 'sqlite';
process.env.SEED_DEFAULT_USERS = 'false';
process.env.NODE_ENV = 'test';

const setupDb = require('../database');
const { runMigrations } = require('../migrations');
const {
    cloudinaryKeyFromUrl,
    createUploadStorageService
} = require('../services/uploadStorageService');
const { createFeedbackRepository } = require('../modules/feedback/feedbackRepository');
const { createFeedbackService } = require('../modules/feedback/feedbackService');
const { createDocumentFileService } = require('../modules/personalInfo/documentFileService');

test('hassas ekler Cloudinary acikken de yerelde tutulur, eski CDN kayitlari temizlenebilir', async () => {
    let deleteAttempts = 0;
    const storage = createUploadStorageService({
        deleteFromCloudinary: async () => {
            deleteAttempts += 1;
            if (deleteAttempts < 3) throw new Error('temporary delete failure');
        }
    });

    assert.deepEqual(await storage.store({
        filename: 'feedback-1.pdf',
        mimetype: 'application/pdf'
    }, 'feedback'), {
        filePath: '/uploads/feedback/feedback-1.pdf',
        provider: 'local',
        storageKey: 'feedback-1.pdf'
    });

    // Cloudinary ayarlari modul yuklenirken okundugu icin ayri process gerekir.
    const { stdout } = await execFileAsync(process.execPath, ['-e', `
        const { docUpload, feedbackUpload, newsUpload, useCloudinary } = require('./config/multer');
        console.log(JSON.stringify([useCloudinary, ...[docUpload, feedbackUpload, newsUpload]
            .map(item => typeof item.storage.getDestination === 'function')]));
    `], {
        cwd: path.join(__dirname, '..'),
        env: {
            ...process.env,
            CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'key', CLOUDINARY_API_SECRET: 'secret'
        }
    });
    assert.deepEqual(JSON.parse(stdout.trim().split('\n').at(-1)), [true, true, true, false]);

    await storage.remove({
        filePath: 'https://cdn.example.test/file.pdf',
        provider: 'cloudinary',
        storageKey: 'calisanportal/feedback/file'
    });
    assert.equal(deleteAttempts, 3);
    assert.equal(
        cloudinaryKeyFromUrl(
            'https://res.cloudinary.com/demo/raw/upload/v123/calisanportal/documents/old-file.pdf'
        ),
        'calisanportal/documents/old-file'
    );
});

test('feedback DB hatasinda yeni dosyayi temizler ve transaction yazilarini geri alir', async t => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'feedback-storage-'));
    process.env.SQLITE_FILENAME = path.join(tempDir, 'test.sqlite');
    const db = await setupDb();
    await runMigrations(db);
    const user = await db.run(
        'INSERT INTO users (employee_id, name, role, status) VALUES (?, ?, ?, ?)',
        ['feedback-storage-user', 'Feedback User', 'employee', 'active']
    );
    t.after(async () => {
        await db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    const removed = [];
    const transaction = work => db.transaction(async tx => {
        const txRepository = createFeedbackRepository(tx);
        return work({
            ...txRepository,
            addHistory: async () => {
                throw new Error('history write failed');
            }
        });
    });
    const service = createFeedbackService(createFeedbackRepository(db), {
        transaction,
        storeFile: async () => ({
            filePath: '/uploads/feedback/new.pdf',
            provider: 'local',
            storageKey: 'new.pdf'
        }),
        removeStoredFile: async stored => removed.push(stored)
    });

    await assert.rejects(
        service.create({
            is_anonymous: false,
            type: 'suggestion',
            title: 'Test',
            content: 'Test content'
        }, user.lastID, { file: { filename: 'new.pdf' }, suggestion: true }),
        /history write failed/
    );
    assert.equal((await db.get('SELECT COUNT(*) AS total FROM feedback')).total, 0);
    assert.equal(removed.length, 1);

    const feedback = await db.run(
        'INSERT INTO feedback (user_id, type, title, content, status) VALUES (?, ?, ?, ?, ?)',
        [user.lastID, 'suggestion', 'Rollback', 'Test', 'assigned']
    );
    await assert.rejects(
        service.addUserComment(feedback.lastID, { id: user.lastID }, { comment: 'İlk görüş' }),
        /history write failed/
    );
    assert.equal(
        (await db.get('SELECT status FROM feedback WHERE id = ?', [feedback.lastID])).status,
        'assigned'
    );
    assert.equal((await db.get('SELECT COUNT(*) AS total FROM feedback_comments WHERE feedback_id = ?', [feedback.lastID])).total, 0);
});

test('belge storage islemleri DB hatasinda gorunen kaydi ve yeni dosyayi korumaz', async () => {
    const removed = [];
    const stored = {
        filePath: '/uploads/documents/new.pdf',
        provider: 'local',
        storageKey: 'new.pdf'
    };
    const storage = {
        store: async () => stored,
        remove: async value => removed.push(value)
    };
    const failedCreate = createDocumentFileService({
        run: async () => { throw new Error('insert failed'); }
    }, storage);
    await assert.rejects(
        failedCreate.uploadDocument({
            file: { filename: 'new.pdf' },
            userId: 1,
            title: 'Belge',
            adminId: 2
        }),
        /insert failed/
    );
    assert.deepEqual(removed, [stored]);

    removed.length = 0;
    const failedDelete = createDocumentFileService({
        get: async () => ({
            file_path: '/uploads/documents/existing.pdf',
            storage_provider: 'local',
            storage_key: 'existing.pdf'
        }),
        run: async () => { throw new Error('delete failed'); }
    }, storage);
    await assert.rejects(failedDelete.deleteDocument(7), /delete failed/);
    assert.equal(removed.length, 0);
});
