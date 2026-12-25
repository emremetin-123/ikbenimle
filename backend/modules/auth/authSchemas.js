const { z } = require('zod');

const loginSchema = z.object({
    employee_id: z.string().trim().min(1).max(50),
    password: z.string().min(1).max(200)
}).strict();

// bcrypt yalnız ilk 72 byte'ı değerlendirir; fazlası sessizce yok sayılmasın.
const newPasswordSchema = z.string().min(10).refine(
    value => Buffer.byteLength(value, 'utf8') <= 72,
    'Password must be at most 72 bytes.'
);

const changePasswordSchema = z.object({
    current_password: z.string().min(1).max(200),
    new_password: newPasswordSchema
}).strict();

module.exports = { loginSchema, changePasswordSchema };
