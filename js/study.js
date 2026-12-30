import * as storage from './storage.js';

const DAY = 24 * 60 * 60 * 1000;
const INTERVALS = [1, 3, 7, 14, 30, 60];

export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
}

function isCodeLine(line) {
    return /(?:[{};]|=>|^\s*(?:\/\/|#|(?:public|private|protected|class|interface|function|const|let|var|if|for|foreach|return|SELECT|FROM|ARG|ENV|docker|git)\b|\d+\.\s)|\b(?:int|decimal|string|bool|void)\s+\w+\s*\()/i.test(line);
}

export function formatQuestionMarkup(value) {
    const text = String(value ?? '').replace(/\r\n?/g, '\n').trim();
    const lines = text.split('\n');
    const codeStart = lines.findIndex((line, index) => index > 0 && isCodeLine(line));
    if (codeStart === -1) return `<span class="question-content">${escapeHtml(text)}</span>`;

    const intro = lines.slice(0, codeStart).join('\n').trim();
    const code = lines.slice(codeStart).join('\n').trim();
    return `${intro ? `<span class="question-content question-intro">${escapeHtml(intro)}</span>` : ''}<pre class="question-code"><code>${escapeHtml(code)}</code></pre>`;
}

export function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

export function recordReview(subjectId, questionId, correct, usedHint = false) {
    const previous = storage.getProgress(subjectId)[questionId];
    const streak = correct && !usedHint ? (previous?.streak || 0) + 1 : 0;
    const interval = streak ? INTERVALS[Math.min(streak - 1, INTERVALS.length - 1)] * DAY : 10 * 60 * 1000;
    storage.saveProgress(subjectId, questionId, {
        correct, usedHint, streak, attempts: (previous?.attempts || 0) + 1,
        reviewedAt: Date.now(), dueAt: Date.now() + interval
    });
    if (correct) storage.removeWrongAnswer(subjectId, questionId);
    else storage.addWrongAnswer(subjectId, questionId);
}

export function questionGroups(subject) {
    const progress = storage.getProgress(subject.id);
    const marked = new Set(storage.getBookmarks(subject.id));
    const wrong = new Set(storage.getWrongAnswers(subject.id));
    return {
        unseen: subject.questions.filter(q => !progress[q.id]),
        marked: subject.questions.filter(q => marked.has(q.id)),
        wrong: subject.questions.filter(q => wrong.has(q.id)),
        due: subject.questions.filter(q => progress[q.id] && (progress[q.id].dueAt || 0) <= Date.now())
            .sort((a, b) => (progress[a.id].dueAt || 0) - (progress[b.id].dueAt || 0))
    };
}

// Keep answer options that depend on their original letter or position in order.
export function optionOrder(question) {
    const text = [question.text, ...question.options].join(' ');
    const positionDependent = /(?:cả|phương án|đáp án|ý|câu)\s+[A-D]\b|\b[A-D]\s*(?:và|hoặc|,|\+)\s*[A-D]\b|(?:tất cả|cả)\s+(?:các\s+)?(?:ý|đáp án|phương án|câu|điều)\s+(?:trên|dưới)|all of the above|none of the above/i.test(text);
    return positionDependent ? [0, 1, 2, 3] : shuffle([0, 1, 2, 3]);
}

export function normalizeSearch(value) {
    return value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd');
}

export function normalizeImport(input) {
    if (!input || !Array.isArray(input.questions) || !input.questions.length) throw new Error('Tệp cần có danh sách questions.');
    const name = String(input.name || input.subject || '').trim();
    if (!name) throw new Error('Tệp cần có tên môn học (name hoặc subject).');
    const id = String(input.id || `subject-${normalizeSearch(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`).trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Mã môn học chỉ được chứa chữ, số, dấu gạch ngang hoặc gạch dưới.');
    const letters = ['A', 'B', 'C', 'D'];
    const chapterNames = new Map();
    for (const chapter of input.chapters || []) {
        const number = Number(chapter.id ?? chapter.chapter);
        if (!Number.isSafeInteger(number) || number < 1 || chapterNames.has(number)) throw new Error('Mã chương không hợp lệ hoặc trùng lặp.');
        chapterNames.set(number, String(chapter.name || chapter.title || `Chương ${number}`));
    }
    const ids = new Set();
    const questions = input.questions.map((q, i) => {
        const questionId = String(q.id || `${id}-${i + 1}`);
        const text = q.text || q.question;
        const options = Array.isArray(q.options) ? q.options : letters.map(letter => q.options?.[letter]);
        const answer = typeof q.answer === 'string' ? letters.indexOf(q.answer.toUpperCase()) : q.answer;
        const chapter = Number(q.chapter ?? 1);
        if (!/^[a-zA-Z0-9_-]+$/.test(questionId) || Object.hasOwn(Object.prototype, questionId) || ids.has(questionId) || typeof text !== 'string' || !text.trim() || options.length !== 4 || options.some(o => typeof o !== 'string' || !o.trim()) || !Number.isInteger(answer) || answer < 0 || answer > 3 || !Number.isSafeInteger(chapter) || chapter < 1) {
            throw new Error(`Câu ${i + 1} không hợp lệ hoặc có mã trùng lặp.`);
        }
        if (q.answer_text != null && q.answer_text !== options[answer]) throw new Error(`Đáp án câu ${i + 1} không khớp.`);
        ids.add(questionId);
        if (!chapterNames.has(chapter)) chapterNames.set(chapter, String(q.chapter_title || `Chương ${chapter}`));
        return { id: questionId, chapter, text, options, answer, hint: String(q.hint || q.section || ''), explanation: String(q.explanation || '') };
    });
    return { id, name, chapters: [...chapterNames].map(([id, name]) => ({ id, name })), questions };
}
