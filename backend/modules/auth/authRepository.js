function createAuthRepository(db) {
    return {
        findByEmployeeId(employeeId) {
            return db.get(`
                SELECT u.*, p.photo_path
                FROM users u
                LEFT JOIN personal_info p ON u.id = p.user_id
                WHERE u.employee_id = ?
            `, [employeeId]);
        },
        findPasswordHash(userId) {
            return db.get('SELECT password_hash FROM users WHERE id = ?', [userId]);
        },
        // Eski hash koşulu, arada yapılan yönetici sıfırlamasının ezilmesini önler.
        async replacePassword(tx, userId, previousHash, nextHash) {
            const result = await tx.run(
                `UPDATE users SET password_hash = ?, must_change_password = 0
                 WHERE id = ? AND password_hash = ?`,
                [nextHash, userId, previousHash]
            );
            return result.changes === 1;
        }
    };
}

module.exports = { createAuthRepository };
