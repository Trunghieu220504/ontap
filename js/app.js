// Ứng dụng chính

import * as storage from './storage.js';
import { Quiz } from './quiz.js';
import { calculateDuration } from './timer.js';
import * as history from './history.js';
import { escapeHtml, normalizeImport, optionOrder, questionGroups } from './study.js';
import { setupStudyTools } from './study-ui.js';
import { unlockSubject } from './subject-access.js';

let subjects = [];
let currentSubject = null;
let currentQuiz = null;
let lastResult = null;
const subjectData = new Map();
let selectedHistoryIndex = null;
let studyTools;

function refreshIcons() {
    window.lucide?.createIcons({ attrs: { 'aria-hidden': 'true' } });
}

function answerLetter(question, index) {
    const position = question.optionOrder?.indexOf(index) ?? index;
    return String.fromCharCode(65 + position);
}

function stat(label, value) {
    return `<div class="overview-stat"><div class="stat-label">${label}</div><div class="stat-value">${value}</div></div>`;
}

// Khởi tạo ứng dụng
async function init() {
    try {
        subjects = await storage.loadSubjects();
        await Promise.all(subjects.map(async subject => {
            if (subject.protected) return;
            subjectData.set(subject.id, await storage.loadSubjectData(subject.dataFile));
        }));
        for (const data of storage.getImportedSubjects()) {
            if (!subjects.some(subject => subject.id === data.id)) {
                subjectData.set(data.id, data);
                subjects.push({ id: data.id, name: data.name });
            }
        }
        renderSubjects();
        setupEventHandlers();
        refreshIcons();
    } catch (error) {
        console.error('Lỗi khởi tạo:', error);
        const message = document.getElementById('app-error');
        message.textContent = 'Không tải được môn học. Vui lòng kiểm tra kết nối và tải lại trang.';
        message.classList.remove('hidden');
        document.getElementById('subjects-list').replaceChildren();
    }
}

// Hiển thị danh sách môn
function renderSubjects() {
    const list = document.getElementById('subjects-list');
    list.innerHTML = subjects.map(subject => {
        const progress = getSubjectProgress(subject.id);
        const data = subjectData.get(subject.id);
        const total = data?.questions.length ?? subject.questionCount;
        const reviewed = progress?.total || 0;
        const percent = Math.round(reviewed / total * 100);
        const wrong = storage.getWrongAnswers(subject.id).length;
        return `
            <button class="subject-card" data-subject-id="${subject.id}">
                <span class="subject-card-top"><span class="subject-icon"><i data-lucide="${subject.id === 'csdl' ? 'database' : subject.id === 'qlda' ? 'folder-kanban' : 'book-open'}" aria-hidden="true"></i></span><span class="subject-code">${escapeHtml(subject.id.toUpperCase())}</span></span>
                <span><span class="subject-name">${escapeHtml(subject.name)}</span><span class="subject-meta" style="display:block">${total} câu hỏi · ${data?.chapters?.length ?? subject.chapterCount ?? 0} chương${subject.protected ? ' · Có mật khẩu' : ''}</span></span>
                <span class="subject-progress"><span class="progress-label"><span>Đã ôn ${reviewed}/${total} câu</span><span>${percent}%</span></span><progress value="${reviewed}" max="${total}" aria-label="Tiến độ ôn ${escapeHtml(subject.name)}"></progress></span>
                <span class="subject-card-footer"><span>${wrong ? `${wrong} câu cần ôn lại` : (reviewed ? `${progress.percent}% đúng trong câu đã ôn` : 'Chưa bắt đầu')}</span><span class="subject-cta">Ôn tập<i data-lucide="${subject.protected && !data ? 'lock-keyhole' : 'arrow-up-right'}" aria-hidden="true"></i></span></span>
            </button>
        `;
    }).join('');
    const totalQuestions = subjects.reduce((sum, subject) => sum + (subjectData.get(subject.id)?.questions.length ?? subject.questionCount), 0);
    const reviewed = subjects.reduce((sum, subject) => sum + (getSubjectProgress(subject.id)?.total || 0), 0);
    document.getElementById('subjects-count').textContent = `${subjects.length} môn`;
    document.getElementById('study-overview').innerHTML = stat('Ngân hàng câu hỏi', totalQuestions) + stat('Câu đã ôn', `${reviewed} <small>/ ${totalQuestions} câu</small>`) + stat('Bài đã hoàn thành', storage.getHistory().length);
    const session = storage.getCurrentSession();
    document.getElementById('resume-session').classList.toggle('hidden', !session);
    if (session) {
        const name = subjects.find(subject => subject.id === session.subjectId)?.name || 'Bài ôn tập';
        const answered = Object.values(session.answers || {}).filter(answer => answer.selected !== undefined).length;
        document.getElementById('resume-info').textContent = `${name} · ${answered}/${session.questions.length} câu đã trả lời${session.endTime ? ' · Thời gian vẫn tiếp tục' : ''}`;
    }
    refreshIcons();
}

function getSubjectProgress(subjectId) {
    const progress = storage.getProgress(subjectId);
    if (!progress || Object.keys(progress).length === 0) return null;

    const total = Object.keys(progress).length;
    const correct = Object.values(progress).filter(q => q.correct).length;
    return {
        total,
        correct,
        percent: total > 0 ? Math.round(correct / total * 100) : 0
    };
}

async function getSubjectData(subject) {
    if (subjectData.has(subject.id)) return subjectData.get(subject.id);
    const data = await unlockSubject(subject);
    if (data) subjectData.set(subject.id, data);
    return data;
}

// Chọn môn
async function selectSubject(subjectId) {
    try {
        const subject = subjects.find(s => s.id === subjectId);
        const data = await getSubjectData(subject);
        if (!data) return;
        currentSubject = data;
        storage.saveLastSubject(subjectId);
        renderModeScreen();
        showScreen('screen-mode');
    } catch (error) {
        console.error('Lỗi tải môn:', error);
        alert(`Không thể tải dữ liệu môn học. Lỗi: ${error.message}`);
    }
}

// Hiển thị màn chọn chế độ
function renderModeScreen() {
    document.getElementById('mode-subject-name').textContent = currentSubject.name;

    const totalQuestions = currentSubject.questions.length;
    document.getElementById('mode-all-desc').textContent = `${totalQuestions} câu`;

    const chapterCount = currentSubject.chapters?.length || 0;
    document.getElementById('mode-chapters-desc').textContent = chapterCount > 0 ? `${chapterCount} chương` : 'Không có';

    const setCount = Math.ceil(totalQuestions / 50);
    document.getElementById('mode-sets-desc').textContent = `${setCount} đề`;

    const groups = questionGroups(currentSubject);
    const wrongCount = groups.wrong.length;
    document.getElementById('mode-wrong-desc').textContent = wrongCount > 0 ? `${wrongCount} câu cần ôn lại` : 'Chưa có câu cần ôn lại';
    document.querySelector('[data-mode="wrong"]').disabled = wrongCount === 0;
    document.querySelector('[data-mode="chapters"]').disabled = chapterCount === 0;
    for (const group of ['unseen', 'marked', 'due']) {
        const count = groups[group].length;
        document.getElementById(`mode-${group}-desc`).textContent = count ? `${count} câu` : 'Chưa có câu';
        document.querySelector(`[data-mode="${group}"]`).disabled = count === 0;
    }
    const progress = getSubjectProgress(currentSubject.id);
    document.getElementById('subject-overview').innerHTML = stat('Tổng câu hỏi', totalQuestions) + stat('Đã ôn', `${progress?.total || 0} <small>câu</small>`) + stat('Tỷ lệ đúng khi ôn', progress ? `${progress.percent}%` : '—');
}

// Chọn chế độ
function selectMode(mode) {
    if (mode === 'all') {
        const questions = [...currentSubject.questions];
        shuffle(questions);
        showTimeConfig(questions, 'Tất cả câu hỏi');
    } else if (mode === 'chapters') {
        renderChaptersScreen();
        showScreen('screen-chapters');
    } else if (mode === 'sets') {
        renderSetsScreen();
        showScreen('screen-sets');
    } else if (mode === 'wrong') {
        startWrongMode();
    } else if (mode === 'custom') {
        studyTools.showCustom();
    } else if (mode === 'flashcards') {
        studyTools.showFlashcards();
    } else {
        const names = { unseen: 'Câu chưa làm', marked: 'Câu đánh dấu', due: 'Ôn đến hạn' };
        const questions = questionGroups(currentSubject)[mode];
        if (questions?.length) showTimeConfig(questions, names[mode]);
    }
}

// Màn chọn chương
function renderChaptersScreen() {
    const list = document.getElementById('chapters-list');
    const chapters = currentSubject.chapters || [];

    if (chapters.length === 0) {
        list.innerHTML = '<p style="color: var(--text-light); padding: 12px 0;">Môn này không có phân chương.</p>';
        updateChaptersSummary();
        return;
    }

    list.innerHTML = chapters.map(chapter => {
        const count = currentSubject.questions.filter(q => q.chapter === chapter.id).length;
        const hasChapterPrefix = /^(chương|bài|phần)\s*\d+/i.test(chapter.name);
        const badgeHtml = hasChapterPrefix ? '' : `<span class="chapter-badge">Chương ${chapter.id}</span>`;
        return `
            <label class="chapter-row chapter-item">
                <div class="chapter-row-left">
                    <input type="checkbox" class="chapter-checkbox" value="${chapter.id}" data-count="${count}">
                    <div class="chapter-info">
                        ${badgeHtml}
                        <span class="chapter-name">${escapeHtml(chapter.name)}</span>
                    </div>
                </div>
                <div class="chapter-row-right">
                    <span class="chapter-count-badge">${count} câu</span>
                </div>
            </label>
        `;
    }).join('');

    updateChaptersSummary();
}

function updateChaptersSummary() {
    const checkboxes = Array.from(document.querySelectorAll('.chapter-checkbox'));
    const checked = checkboxes.filter(cb => cb.checked);

    checkboxes.forEach(cb => {
        const row = cb.closest('.chapter-row');
        if (row) {
            row.classList.toggle('selected', cb.checked);
        }
    });

    const totalChapters = checkboxes.length;
    const selectedChapters = checked.length;
    const selectedQuestions = checked.reduce((sum, cb) => sum + (parseInt(cb.dataset.count, 10) || 0), 0);

    const totalEl = document.getElementById('total-chapters-count');
    const selectedChaptersEl = document.getElementById('selected-chapters-count');
    const selectedQuestionsEl = document.getElementById('selected-questions-count');
    const startBtn = document.getElementById('btn-start-chapters');

    if (totalEl) totalEl.textContent = totalChapters;
    if (selectedChaptersEl) selectedChaptersEl.textContent = selectedChapters;
    if (selectedQuestionsEl) selectedQuestionsEl.textContent = selectedQuestions;

    if (startBtn) {
        startBtn.disabled = selectedQuestions === 0;
        startBtn.textContent = selectedQuestions > 0 
            ? `Bắt đầu (${selectedQuestions} câu)` 
            : 'Bắt đầu';
    }
}

function startChaptersMode() {
    const selected = Array.from(document.querySelectorAll('.chapter-checkbox:checked'))
        .map(cb => parseInt(cb.value));

    if (selected.length === 0) {
        alert('Vui lòng chọn ít nhất một chương');
        return;
    }

    const questions = currentSubject.questions.filter(q => selected.includes(q.chapter));
    shuffle(questions);
    const modeTitle = selected.length === (currentSubject.chapters?.length || 0)
        ? 'Tất cả các chương'
        : `Chương ${selected.join(', ')}`;
    showTimeConfig(questions, modeTitle);
}

// Màn chọn đề
function renderSetsScreen() {
    const totalQuestions = currentSubject.questions.length;
    const setCount = Math.ceil(totalQuestions / 50);

    const list = document.getElementById('sets-list');
    list.innerHTML = Array.from({ length: setCount }, (_, i) => {
        const setNum = i + 1;
        const start = i * 50;
        const end = Math.min((i + 1) * 50, totalQuestions);
        const count = end - start;
        return `
            <button class="set-card set-btn" data-set="${setNum}">
                <div class="set-card-header">
                    <span class="set-badge">Đề ${setNum}</span>
                    <span class="set-count-badge">${count} câu</span>
                </div>
                <div class="set-range-text">Câu ${start + 1} – ${end}</div>
                <div class="set-start-hint">
                    <span>Làm đề này</span>
                    <span class="set-arrow">→</span>
                </div>
            </button>
        `;
    }).join('');
}

function startSetMode(setNum) {
    const start = (setNum - 1) * 50;
    const end = Math.min(setNum * 50, currentSubject.questions.length);
    let questions = currentSubject.questions.slice(start, end);

    const shouldShuffle = document.getElementById('checkbox-shuffle-set').checked;
    if (shouldShuffle) {
        shuffle(questions);
    }

    showTimeConfig(questions, `Đề ${setNum}`);
}

// Chế độ câu đã làm sai
function startWrongMode() {
    const wrongIds = storage.getWrongAnswers(currentSubject.id);
    if (wrongIds.length === 0) {
        alert('Chưa có câu làm sai. Hãy làm bài để ghi nhận câu sai.');
        return;
    }

    const questions = currentSubject.questions.filter(q => wrongIds.includes(q.id));
    if (questions.length === 0) {
        alert('Không tìm thấy câu hỏi tương ứng.');
        return;
    }

    shuffle(questions);
    showTimeConfig(questions, 'Câu đã làm sai');
}

// Màn cấu hình thời gian
function showTimeConfig(questions, modeName) {
    const count = questions.length;
    const minutes = calculateDuration(count);
    document.getElementById('quiz-minutes').value = minutes;
    document.getElementById('quiz-minutes').disabled = document.getElementById('checkbox-unlimited-time').checked;

    document.getElementById('time-info').textContent = `${currentSubject.name} · ${modeName} · ${count} câu · ${minutes} phút`;

    showScreen('screen-time-config');

    // Lưu tạm để dùng khi bấm Bắt đầu
    window._pendingQuiz = { questions, modeName, minutes };
}

function startQuiz() {
    const unlimited = document.getElementById('checkbox-unlimited-time').checked;
    const timeInput = document.getElementById('quiz-minutes');
    if (!unlimited && !timeInput.reportValidity()) return;
    if (storage.getCurrentSession() && !confirm('Bắt đầu bài mới sẽ thay thế bài đang lưu. Tiếp tục?')) return;
    const { questions, modeName } = window._pendingQuiz;
    const minutes = Number(timeInput.value);
    const answerMode = document.querySelector('input[name="answer-mode"]:checked')?.value || 'instant';

    currentQuiz = new Quiz(currentSubject, questions, modeName, handleQuizUpdate);
    currentQuiz.answerMode = answerMode; // 'instant' | 'exam'
    if (document.getElementById('checkbox-shuffle-answers').checked) {
        currentQuiz.optionOrders = Object.fromEntries(questions.map(question => [question.id, optionOrder(question)]));
    }
    document.getElementById('timer-display').textContent = 'Không giới hạn';
    document.getElementById('timer-display').style.color = '';
    document.getElementById('question-map').open = window.matchMedia('(min-width: 960px)').matches;

    if (!unlimited) {
        currentQuiz.startTimer(minutes);
    }
    currentQuiz.saveSession();

    renderQuiz();
    showScreen('screen-quiz');
    delete window._pendingQuiz;
}

// Render giao diện làm bài
function renderQuiz() {
    document.getElementById('quiz-subject-name').textContent = currentSubject.name;
    document.getElementById('quiz-mode-name').textContent = currentQuiz.mode;
    document.getElementById('btn-save-exit').title = currentQuiz.endTime
        ? 'Lưu bài và về môn học. Thời gian làm bài vẫn tiếp tục.'
        : 'Lưu bài và về môn học';

    renderQuestionNavigation();
    renderCurrentQuestion();
}

function renderQuestionNavigation() {
    const nav = document.getElementById('question-navigation');
    const isExamMode = currentQuiz.answerMode === 'exam' && !currentQuiz.submitted;
    const bookmarks = new Set(storage.getBookmarks(currentSubject.id));

    nav.innerHTML = currentQuiz.questions.map((q, i) => {
        const answer = currentQuiz.answers[q.id];
        let className = 'nav-btn';

        if (i === currentQuiz.currentIndex) {
            className += ' active';
        }

        if (answer?.selected !== undefined) {
            if (isExamMode) {
                className += ' answered';
            } else {
                const isCorrect = answer.selected === q.answer;
                className += isCorrect ? ' correct' : ' incorrect';
            }
        }

        const state = answer?.selected === undefined ? 'Chưa trả lời' : (isExamMode ? 'Đã trả lời' : (answer.selected === q.answer ? 'Đúng' : 'Sai'));
        const marked = bookmarks.has(q.id);
        return `<button class="${className}${marked ? ' marked' : ''}" data-index="${i}" aria-label="Câu ${i + 1}: ${state}${marked ? ', đã đánh dấu' : ''}" title="Câu ${i + 1}: ${state}${marked ? ', đã đánh dấu' : ''}" ${i === currentQuiz.currentIndex ? 'aria-current="step"' : ''}>${i + 1}</button>`;
    }).join('');
    const answered = currentQuiz.questions.length - currentQuiz.getUnansweredCount();
    document.getElementById('answered-summary').textContent = `${answered}/${currentQuiz.questions.length} câu đã trả lời`;
    const progress = document.getElementById('quiz-progress');
    progress.max = currentQuiz.questions.length;
    progress.value = answered;
    document.getElementById('btn-next-unanswered').disabled = currentQuiz.getUnansweredCount() === 0;

    nav.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            currentQuiz.goToQuestion(parseInt(btn.dataset.index));
            document.getElementById('question-text').focus({ preventScroll: true });
        });
    });
}

function renderCurrentQuestion() {
    const question = currentQuiz.getCurrentQuestion();
    const answer = currentQuiz.answers[question.id];
    const isAnswered = answer?.selected !== undefined;
    const isExamMode = currentQuiz.answerMode === 'exam' && !currentQuiz.submitted;
    // In exam mode, treat as "not yet revealed" until submitted
    const showResult = isAnswered && !isExamMode;
    const order = currentQuiz.optionOrders[question.id] || [0, 1, 2, 3];
    const bookmark = document.getElementById('btn-bookmark');
    const marked = storage.getBookmarks(currentSubject.id).includes(question.id);
    bookmark.setAttribute('aria-pressed', String(marked));
    bookmark.setAttribute('aria-label', marked ? 'Bỏ đánh dấu câu hỏi' : 'Đánh dấu câu hỏi');
    bookmark.title = bookmark.getAttribute('aria-label');

    const qNum = currentQuiz.currentIndex + 1;
    const totalQ = currentQuiz.questions.length;
    const cleanText = question.text.replace(/^câu\s*\d+\s*[:.]\s*/i, '');

    document.getElementById('question-text').innerHTML = `
        <span class="question-number">Câu ${qNum}:</span> <span class="question-content">${escapeHtml(cleanText)}</span>
    `;

    const progressBadge = document.getElementById('question-progress-badge');
    if (progressBadge) {
        progressBadge.textContent = `Câu ${qNum} / ${totalQ}`;
    }

    const optionsHtml = order.map((i, position) => {
        const option = question.options[i];
        let className = 'option';

        if (showResult) {
            // Instant mode: show correct/incorrect immediately
            if (i === question.answer) className += ' correct';
            if (i === answer.selected) {
                className += ' selected';
                if (i !== question.answer) className += ' incorrect';
            }
        } else if (isAnswered && isExamMode) {
            // Exam mode: only highlight selected, no color feedback
            if (i === answer.selected) className += ' selected exam-selected';
        }

        return `
            <button class="${className}" data-index="${i}" aria-pressed="${answer?.selected === i}" ${showResult ? 'disabled' : ''}>
                <span class="option-label">${String.fromCharCode(65 + position)}</span>
                <span class="option-text">${escapeHtml(option)}</span>
            </button>
        `;
    }).join('');

    const optionsContainer = document.getElementById('question-options');
    optionsContainer.innerHTML = optionsHtml;

    if (!isAnswered || isExamMode) {
        optionsContainer.querySelectorAll('.option').forEach(btn => {
            btn.addEventListener('click', () => {
                const index = parseInt(btn.dataset.index);
                currentQuiz.selectAnswer(index);
                if (isExamMode) {
                    optionsContainer.querySelector(`[data-index="${index}"]`).focus({ preventScroll: true });
                } else {
                    document.getElementById('answer-feedback').focus({ preventScroll: true });
                }
            });
        });
    }

    const feedback = document.getElementById('answer-feedback');
    feedback.className = `answer-feedback ${showResult ? (answer.selected === question.answer ? 'correct' : 'incorrect') : 'hidden'}`;
    feedback.textContent = showResult ? (answer.selected === question.answer ? 'Chính xác.' : `Chưa chính xác. Đáp án đúng là ${String.fromCharCode(65 + order.indexOf(question.answer))}.`) : '';

    // Gợi ý — ẩn trong chế độ thi
    const hintBtn = document.getElementById('btn-hint');
    const hintText = document.getElementById('hint-text');

    if (question.hint && !isAnswered && !isExamMode) {
        hintBtn.classList.remove('hidden');
        hintBtn.onclick = () => {
            currentQuiz.useHint();
            hintText.textContent = question.hint;
            hintText.classList.remove('hidden');
            hintBtn.disabled = true;
        };

        if (answer?.usedHint) {
            hintText.textContent = question.hint;
            hintText.classList.remove('hidden');
            hintBtn.disabled = true;
        } else {
            hintText.classList.add('hidden');
            hintBtn.disabled = false;
        }
    } else {
        hintBtn.classList.add('hidden');
        hintText.classList.add('hidden');
    }

    // Giải thích — chỉ hiện sau khi trả lời ở chế độ instant, hoặc sau nộp bài
    const explanationEl = document.getElementById('explanation-text');
    if (showResult && question.explanation) {
        explanationEl.textContent = question.explanation;
        explanationEl.classList.remove('hidden');
    } else {
        explanationEl.classList.add('hidden');
    }

    // Exam mode badge indicator
    const examBadge = document.getElementById('exam-mode-indicator');
    if (examBadge) {
        examBadge.classList.toggle('hidden', !isExamMode);
    }

    // Navigation buttons
    document.getElementById('btn-prev').disabled = currentQuiz.currentIndex === 0;
    document.getElementById('btn-next').disabled = currentQuiz.currentIndex === currentQuiz.questions.length - 1;
}

// Xử lý cập nhật từ Quiz
function handleQuizUpdate(update) {
    if (update.type === 'timer') {
        const display = document.getElementById('timer-display');
        const timeStr = `${update.minutes}:${update.seconds.toString().padStart(2, '0')}`;
        display.textContent = timeStr;
        display.style.color = update.isWarning ? 'var(--incorrect)' : '';
    } else if (update.type === 'answer') {
        renderQuestionNavigation();
        renderCurrentQuestion();
    } else if (update.type === 'navigate') {
        renderCurrentQuestion();
        renderQuestionNavigation();
    } else if (update.type === 'submitted') {
        lastResult = update.result;
        renderResult(update.result);
        showScreen('screen-result');
    }
}

// Nộp bài
function submitQuiz() {
    currentQuiz.submit();
}

// Hiển thị kết quả
function renderResult(result) {
    document.getElementById('checkbox-filter-wrong').checked = false;
    const summary = document.getElementById('result-summary');
    summary.innerHTML = `
        <div class="result-stat">
            <div class="value">${result.score}</div>
            <div class="label">Điểm</div>
        </div>
        <div class="result-stat">
            <div class="value" style="color: var(--correct)">${result.correct}</div>
            <div class="label">Đúng</div>
        </div>
        <div class="result-stat">
            <div class="value" style="color: var(--incorrect)">${result.incorrect}</div>
            <div class="label">Sai</div>
        </div>
        <div class="result-stat">
            <div class="value" style="color: var(--text-light)">${result.skipped}</div>
            <div class="label">Bỏ qua</div>
        </div>
        <div class="result-stat">
            <div class="value">${formatDuration(result.duration)}</div>
            <div class="label">Thời gian</div>
        </div>
    `;

    renderResultQuestions(result.results, false);

    // Ẩn/hiện nút làm lại câu sai
    const wrongCount = result.incorrect + result.skipped;
    document.getElementById('btn-redo-wrong').style.display = wrongCount > 0 ? '' : 'none';
}

function renderResultQuestions(results, filterWrong) {
    const filtered = filterWrong ? results.filter(r => !r.isCorrect) : results;

    const details = document.getElementById('result-details');
    if (filtered.length === 0) {
        details.innerHTML = '<p class="empty-state">Không có câu sai hoặc bỏ qua trong bài này.</p>';
        return;
    }
    details.innerHTML = filtered.map(r => {
        const actualIndex = results.indexOf(r);
        const badge = r.isSkipped ? 'skipped' : (r.isCorrect ? 'correct' : 'incorrect');
        const badgeText = r.isSkipped ? 'Bỏ qua' : (r.isCorrect ? 'Đúng' : 'Sai');

        return `
            <div class="card result-question">
                <div class="question-header">
                    <strong>Câu ${actualIndex + 1}</strong>
                    <span class="badge ${badge}">${badgeText}</span>
                </div>
                    <div style="margin-bottom: 12px;">${escapeHtml(r.text)}</div>
                ${r.selected !== undefined ? `
                    <div class="answer-line">
                        Bạn chọn: <strong>${answerLetter(r, r.selected)}. ${escapeHtml(r.options[r.selected])}</strong>
                    </div>
                ` : ''}
                <div class="answer-line">
                    Đáp án đúng: <strong style="color: var(--correct)">${answerLetter(r, r.answer)}. ${escapeHtml(r.options[r.answer])}</strong>
                </div>
                ${r.usedHint ? '<div class="answer-line" style="font-style: italic;">Đã dùng gợi ý</div>' : ''}
                ${r.explanation ? `<div style="margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); font-size: 0.875rem;">${escapeHtml(r.explanation)}</div>` : ''}
            </div>
        `;
    }).join('');
}

// Làm lại câu sai từ kết quả vừa nộp
function redoWrongFromResult() {
    if (!lastResult) return;

    const wrongQuestionIds = lastResult.results
        .filter(r => !r.isCorrect)
        .map(r => r.id);

    if (wrongQuestionIds.length === 0) {
        alert('Không có câu sai hoặc bỏ qua.');
        return;
    }

    const questions = currentSubject.questions.filter(q => wrongQuestionIds.includes(q.id));
    shuffle(questions);
    showTimeConfig(questions, 'Làm lại câu sai');
}

// Khôi phục session
async function resumeSession(session) {
    try {
        const subject = subjects.find(s => s.id === session.subjectId);
        const data = await getSubjectData(subject);
        if (!data) return;
        currentSubject = data;

        const questions = session.questions
            .map(id => currentSubject.questions.find(q => q.id === id))
            .filter(q => q);

        if (questions.length === 0) {
            throw new Error('Không tìm thấy câu hỏi trong session');
        }

        currentQuiz = new Quiz(currentSubject, questions, session.mode, handleQuizUpdate);
        currentQuiz.currentIndex = Math.max(0, Math.min(session.currentIndex || 0, questions.length - 1));
        currentQuiz.answers = session.answers || {};
        currentQuiz.startTime = session.startTime;
        currentQuiz.answerMode = session.answerMode || 'instant';
        currentQuiz.optionOrders = session.optionOrders || {};
        document.getElementById('timer-display').textContent = 'Không giới hạn';
        document.getElementById('timer-display').style.color = '';
        document.getElementById('question-map').open = window.matchMedia('(min-width: 960px)').matches;

        if (session.endTime) {
            currentQuiz.restoreTimer(session.endTime);
        }
        if (currentQuiz.submitted) return;

        renderQuiz();
        showScreen('screen-quiz');
    } catch (error) {
        console.error('Lỗi khôi phục session:', error);
        alert('Không thể khôi phục bài làm. Bắt đầu bài mới.');
        storage.clearCurrentSession();
    }
}

// Hiển thị lịch sử
function showHistoryScreen() {
    const container = document.getElementById('history-list');
    history.renderHistoryList(container, viewHistoryDetail);
    const records = storage.getHistory();
    const average = records.length ? (records.reduce((sum, record) => sum + Number(record.score), 0) / records.length).toFixed(1) : '—';
    document.getElementById('history-overview').innerHTML = stat('Bài đã hoàn thành', records.length) + stat('Điểm trung bình', average) + stat('Tổng thời gian', `${Math.floor(records.reduce((sum, record) => sum + record.duration, 0) / 60)} <small>phút</small>`);
    document.getElementById('btn-clear-history').disabled = records.length === 0;
    document.getElementById('btn-export-history').disabled = records.length === 0;
    showScreen('screen-history');
}

function viewHistoryDetail(record, index) {
    selectedHistoryIndex = index;
    const container = document.getElementById('history-detail-summary');
    const questionsContainer = document.getElementById('history-detail-questions');

    // Tìm subject
    const subject = subjects.find(s => s.id === record.subjectId);
    if (!subject) {
        alert('Không tìm thấy dữ liệu môn học');
        return;
    }

    // Load subject data và render
    getSubjectData(subject).then(subjectData => {
        if (!subjectData) return;
        const questions = record.questions.map(q => {
            const question = subjectData.questions.find(sq => sq.id === q.id);
            return question ? { ...question, ...q } : null;
        }).filter(q => q);

        container.innerHTML = `
            <div class="history-detail-heading">
                <h2>${escapeHtml(record.subjectName)} - ${escapeHtml(record.mode)}</h2>
                <p style="color: var(--text-light); margin-bottom: 20px;">
                    ${formatDate(record.timestamp)} • ${formatDuration(record.duration)}
                </p>

                <div class="result-summary">
                    <div class="result-stat">
                        <div class="value">${escapeHtml(record.score)}</div>
                        <div class="label">Điểm</div>
                    </div>
                    <div class="result-stat">
                        <div class="value" style="color: var(--correct)">${escapeHtml(record.correct)}</div>
                        <div class="label">Đúng</div>
                    </div>
                    <div class="result-stat">
                        <div class="value" style="color: var(--incorrect)">${escapeHtml(record.incorrect)}</div>
                        <div class="label">Sai</div>
                    </div>
                    <div class="result-stat">
                        <div class="value" style="color: var(--text-light)">${escapeHtml(record.skipped)}</div>
                        <div class="label">Bỏ qua</div>
                    </div>
                </div>
            </div>
        `;

        questionsContainer.innerHTML = questions.map((q, i) => `
            <div class="card result-question">
                <div class="question-header">
                    <strong>Câu ${i + 1}</strong>
                    <span class="badge ${q.correct ? 'correct' : (q.selected !== undefined ? 'incorrect' : 'skipped')}">
                        ${q.correct ? 'Đúng' : (q.selected !== undefined ? 'Sai' : 'Bỏ qua')}
                    </span>
                </div>
                <div style="margin-bottom: 12px;">${escapeHtml(q.text)}</div>
                ${q.selected !== undefined ? `
                    <div class="answer-line">
                        Bạn chọn: <strong>${answerLetter(q, q.selected)}. ${escapeHtml(q.options[q.selected])}</strong>
                    </div>
                ` : ''}
                <div class="answer-line">
                    Đáp án đúng: <strong style="color: var(--correct)">${answerLetter(q, q.answer)}. ${escapeHtml(q.options[q.answer])}</strong>
                </div>
                ${q.usedHint ? '<div class="answer-line" style="font-style: italic;">Đã dùng gợi ý</div>' : ''}
                ${q.explanation ? `<div style="margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); font-size: 0.875rem;">${escapeHtml(q.explanation)}</div>` : ''}
            </div>
        `).join('');

        showScreen('screen-history-detail');
    }).catch(error => {
        console.error('Lỗi tải chi tiết lịch sử:', error);
        alert('Không thể tải chi tiết bài làm');
    });
}

// Hiển thị màn hình
function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
    document.getElementById(screenId).classList.remove('hidden');
    document.body.classList.toggle('is-quizzing', screenId === 'screen-quiz');
    document.getElementById('nav-subjects').toggleAttribute('aria-current', !screenId.includes('history'));
    document.getElementById('nav-history').toggleAttribute('aria-current', screenId.includes('history'));
    const activeNav = document.querySelector('.nav-link[aria-current]');
    activeNav?.setAttribute('aria-current', 'page');
    window.scrollTo({ top: 0, behavior: 'instant' });
    const heading = document.querySelector(`#${screenId} h1, #${screenId} h2, #${screenId} #question-text`);
    if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
    }
    refreshIcons();
}

function goHome() {
    if (currentQuiz && !currentQuiz.submitted) {
        currentQuiz.saveSession();
        currentQuiz.timer?.stop();
    }
    currentQuiz = null;
    renderSubjects();
    showScreen('screen-subjects');
}

// Xáo trộn mảng
function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
}

// Format thời gian
function formatDuration(seconds) {
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

function formatDate(timestamp) {
    const date = new Date(timestamp);
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = date.getFullYear();
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    return `${day}/${month}/${year} ${hours}:${minutes}`;
}

// Thiết lập sự kiện
function setupEventHandlers() {
    setupAppPreferences();
    studyTools = setupStudyTools({
        getSubject: () => currentSubject, showScreen, showTimeConfig, refreshIcons,
        returnToMode: () => { renderModeScreen(); showScreen('screen-mode'); }
    });
    document.getElementById('btn-import-subject').addEventListener('click', () => document.getElementById('file-import-subject').click());
    document.getElementById('file-import-subject').addEventListener('change', async event => {
        const file = event.target.files[0];
        if (!file) return;
        const status = document.getElementById('import-subject-status');
        try {
            const data = normalizeImport(JSON.parse(await file.text()));
            if (subjects.some(subject => subject.id === data.id || subject.name === data.name)) throw new Error('Môn học này đã tồn tại.');
            storage.saveImportedSubject(data);
            subjectData.set(data.id, data);
            subjects.push({ id: data.id, name: data.name });
            renderSubjects();
            status.className = 'notice info';
            status.textContent = `Đã thêm ${data.name} (${data.questions.length} câu). Dữ liệu được lưu trên trình duyệt này.`;
        } catch (error) {
            status.className = 'notice error';
            status.textContent = `Không thể nhập môn học. ${error.message}`;
        } finally { event.target.value = ''; }
    });
    document.getElementById('checkbox-unlimited-time').addEventListener('change', event => {
        document.getElementById('quiz-minutes').disabled = event.target.checked;
    });
    document.getElementById('btn-bookmark').addEventListener('click', () => {
        try {
            storage.toggleBookmark(currentSubject.id, currentQuiz.getCurrentQuestion().id);
            renderCurrentQuestion();
            renderQuestionNavigation();
        } catch { alert('Không thể lưu đánh dấu. Vui lòng kiểm tra bộ nhớ trình duyệt.'); }
    });
    document.getElementById('btn-home').addEventListener('click', goHome);
    document.getElementById('nav-subjects').addEventListener('click', goHome);
    document.getElementById('nav-history').addEventListener('click', showHistoryScreen);
    document.getElementById('btn-save-exit').addEventListener('click', goHome);
    document.getElementById('btn-resume').addEventListener('click', async event => {
        const button = event.currentTarget;
        const session = storage.getCurrentSession();
        if (!session) return;
        button.disabled = true;
        try {
            await resumeSession(session);
        } finally {
            button.disabled = false;
        }
    });
    document.getElementById('btn-discard-session').addEventListener('click', () => {
        if (!confirm('Bỏ bài đang làm? Các câu trả lời trong bài này sẽ không được lưu vào lịch sử.')) return;
        storage.clearCurrentSession();
        renderSubjects();
    });
    document.getElementById('btn-next-unanswered').addEventListener('click', () => {
        for (let offset = 1; offset <= currentQuiz.questions.length; offset++) {
            const index = (currentQuiz.currentIndex + offset) % currentQuiz.questions.length;
            if (currentQuiz.answers[currentQuiz.questions[index].id]?.selected === undefined) {
                currentQuiz.goToQuestion(index);
                document.getElementById('question-text').focus({ preventScroll: true });
                break;
            }
        }
    });
    // Chọn môn
    document.getElementById('subjects-list').addEventListener('click', e => {
        const card = e.target.closest('.subject-card');
        if (card) {
            selectSubject(card.dataset.subjectId);
        }
    });

    // Quay lại chọn môn
    document.getElementById('btn-back-to-subjects').addEventListener('click', () => {
        renderSubjects();
        showScreen('screen-subjects');
    });

    // Chọn chế độ
    document.querySelectorAll('.mode-btn').forEach(btn => {
        btn.addEventListener('click', () => selectMode(btn.dataset.mode));
    });

    // Chọn chương
    document.getElementById('btn-back-to-mode').addEventListener('click', () => {
        showScreen('screen-mode');
    });
    document.getElementById('btn-start-chapters').addEventListener('click', startChaptersMode);

    document.getElementById('btn-select-all-chapters')?.addEventListener('click', () => {
        document.querySelectorAll('.chapter-checkbox').forEach(cb => {
            cb.checked = true;
        });
        updateChaptersSummary();
    });

    document.getElementById('btn-deselect-all-chapters')?.addEventListener('click', () => {
        document.querySelectorAll('.chapter-checkbox').forEach(cb => {
            cb.checked = false;
        });
        updateChaptersSummary();
    });

    document.getElementById('chapters-list')?.addEventListener('change', (e) => {
        if (e.target.classList.contains('chapter-checkbox')) {
            updateChaptersSummary();
        }
    });

    // Chọn đề
    document.getElementById('btn-back-to-mode-sets').addEventListener('click', () => {
        showScreen('screen-mode');
    });
    document.getElementById('sets-list').addEventListener('click', e => {
        const btn = e.target.closest('.set-btn');
        if (btn) {
            startSetMode(parseInt(btn.dataset.set));
        }
    });

    // Cấu hình thời gian
    document.getElementById('btn-start-quiz').addEventListener('click', startQuiz);
    document.getElementById('btn-cancel-quiz').addEventListener('click', () => {
        showScreen('screen-mode');
        delete window._pendingQuiz;
    });

    // Quiz controls
    document.getElementById('btn-prev').addEventListener('click', () => {
        currentQuiz.prevQuestion();
    });
    document.getElementById('btn-next').addEventListener('click', () => {
        currentQuiz.nextQuestion();
    });
    document.getElementById('btn-submit').addEventListener('click', submitQuiz);

    // Result screen
    document.getElementById('checkbox-filter-wrong').addEventListener('change', e => {
        if (lastResult) {
            renderResultQuestions(lastResult.results, e.target.checked);
        }
    });
    document.getElementById('btn-redo-wrong').addEventListener('click', redoWrongFromResult);
    document.getElementById('btn-back-to-mode-result').addEventListener('click', () => {
        lastResult = null;
        currentQuiz = null;
        renderModeScreen();
        showScreen('screen-mode');
    });

    // History
    document.getElementById('btn-view-history').addEventListener('click', showHistoryScreen);
    document.getElementById('btn-back-from-history').addEventListener('click', () => {
        if (currentSubject) {
            renderModeScreen();
            showScreen('screen-mode');
        } else {
            goHome();
        }
    });
    document.getElementById('btn-back-to-history').addEventListener('click', () => {
        showHistoryScreen();
    });

    document.getElementById('btn-export-history').addEventListener('click', () => {
        history.exportHistoryFile();
    });

    document.getElementById('btn-import-history').addEventListener('click', () => {
        document.getElementById('file-import-history').click();
    });

    document.getElementById('file-import-history').addEventListener('change', e => {
        const file = e.target.files[0];
        if (file) {
            history.importHistoryFile(
                file,
                () => {
                    alert('Nhập lịch sử thành công');
                    showHistoryScreen();
                },
                (error) => {
                    alert(`Lỗi nhập lịch sử: ${error}`);
                }
            );
            e.target.value = '';
        }
    });

    document.getElementById('btn-clear-history').addEventListener('click', () => {
        if (confirm('Bạn có chắc muốn xoá toàn bộ lịch sử?')) {
            storage.clearHistory();
            showHistoryScreen();
        }
    });

    document.getElementById('btn-delete-history-item').addEventListener('click', () => {
        if (selectedHistoryIndex !== null && confirm('Xoá bài làm này khỏi lịch sử?')) {
            storage.deleteHistory(selectedHistoryIndex);
            selectedHistoryIndex = null;
            showHistoryScreen();
        }
    });

    // Xử lý thoát trang
    window.addEventListener('beforeunload', e => {
        if (currentQuiz && !currentQuiz.submitted) {
            e.preventDefault();
            e.returnValue = '';
        }
    });
}

function setupAppPreferences() {
    const themeButton = document.getElementById('btn-theme');
    const themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
    function applyTheme(dark) {
        document.documentElement.classList.add('theme-changing');
        document.documentElement.dataset.theme = dark ? 'dark' : 'light';
        themeButton.setAttribute('aria-pressed', String(dark));
        themeButton.setAttribute('aria-label', dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối');
        themeButton.title = themeButton.getAttribute('aria-label');
        themeButton.innerHTML = `<i data-lucide="${dark ? 'sun' : 'moon'}" aria-hidden="true"></i>`;
        document.querySelector('meta[name="theme-color"]').content = dark ? '#171c23' : '#ffffff';
        refreshIcons();
        requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('theme-changing')));
    }
    let savedTheme = localStorage.getItem('theme');
    applyTheme(savedTheme ? savedTheme === 'dark' : themeMedia.matches);
    themeMedia.addEventListener('change', event => { if (!savedTheme) applyTheme(event.matches); });
    themeButton.addEventListener('click', () => {
        savedTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        localStorage.setItem('theme', savedTheme);
        applyTheme(savedTheme === 'dark');
    });
    const installButton = document.getElementById('btn-install');
    let installPrompt;
    window.addEventListener('beforeinstallprompt', event => {
        event.preventDefault();
        installPrompt = event;
        installButton.classList.remove('hidden');
    });
    installButton.addEventListener('click', async () => {
        if (!installPrompt) return;
        await installPrompt.prompt();
        installPrompt = null;
        installButton.classList.add('hidden');
    });
    window.addEventListener('appinstalled', () => installButton.classList.add('hidden'));
}

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Không thể bật chế độ ngoại tuyến:', error));
}

init();
