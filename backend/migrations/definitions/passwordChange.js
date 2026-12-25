module.exports = [{
    version: '027_password_change',
    async up(db) {
        await db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;');
    },
    async down(db) {
        await db.exec('ALTER TABLE users DROP COLUMN must_change_password;');
    }
}];
