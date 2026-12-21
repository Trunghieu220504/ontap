import { readFile, writeFile } from 'node:fs/promises';
import { randomBytes, webcrypto } from 'node:crypto';

// Usage: AI_SUBJECT_PASSWORD=<password> node tools/import-ai.mjs <source.json>
const sourceFile = process.argv[2];
const password = process.env.AI_SUBJECT_PASSWORD;
if (!sourceFile || !password) throw new Error('Source file and AI_SUBJECT_PASSWORD are required.');
const source = JSON.parse((await readFile(sourceFile, 'utf8')).replace(/^\uFEFF/, ''));
const modules = [...new Set(source.questions.map(question => question.module))];
const ids = new Set();
const subject = {
    id: 'ai',
    name: 'Ôn thi trắc nghiệm AI',
    chapters: modules.map((module, index) => ({ id: index + 1, name: `Phần ${module}` })),
    questions: source.questions.map(question => {
        if (ids.has(question.id) || !question.question || !Array.isArray(question.options)
            || question.options.length !== 4 || !question.options.every(option => typeof option === 'string')
            || !Number.isInteger(question.correctAnswer) || question.correctAnswer < 0 || question.correctAnswer > 3) {
            throw new Error(`Invalid question: ${question.id}`);
        }
        ids.add(question.id);
        return {
            id: `ai-${String(question.id).padStart(3, '0')}`,
            chapter: modules.indexOf(question.module) + 1,
            text: question.question,
            options: question.options,
            answer: question.correctAnswer,
            hint: question.topic,
            explanation: question.explanation,
            topic: question.topic,
            difficulty: question.difficulty
        };
    })
};
if (subject.questions.length !== 600 || modules.length !== 4) throw new Error('Expected 600 questions in four modules.');
const salt = randomBytes(16);
const iv = randomBytes(12);
const material = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
const key = await webcrypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']
);
const ciphertext = await webcrypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(subject))
);
const envelope = {
    version: 1,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    ciphertext: Buffer.from(ciphertext).toString('base64')
};
await writeFile(new URL('../data/ai.encrypted.json', import.meta.url), `${JSON.stringify(envelope, null, 2)}\n`);
console.log(`Imported ${subject.questions.length} AI questions in ${modules.length} modules.`);
