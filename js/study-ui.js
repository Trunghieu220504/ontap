import * as storage from './storage.js';
import { escapeHtml, formatQuestionMarkup, normalizeSearch, questionGroups, recordReview, shuffle } from './study.js';

const $ = id => document.getElementById(id);
const PAGE_SIZE = 20;

export function setupStudyTools({ getSubject, showScreen, showTimeConfig, returnToMode, refreshIcons }) {
    let bankPage = 0;
    let bankQuestions = [];
    let flashQuestions = [];
    let flashIndex = 0;
    const flashRatings = new Map();
    const flashCard = $('flash-card');
    let flashFlipped = false;
    let flashPointer = null;
    let suppressFlashClick = false;

    function fillChapters(id) {
        const subject = getSubject();
        $(id).innerHTML = '<option value="all">Tất cả các chương</option>' + subject.chapters.map(chapter =>
            `<option value="${chapter.id}">${escapeHtml(chapter.name)}</option>`).join('');
    }

    function chapterQuestions(selectId) {
        const chapter = $(selectId).value;
        return getSubject().questions.filter(question => chapter === 'all' || String(question.chapter) === chapter);
    }

    function updateCustomCount() {
        const count = chapterQuestions('custom-chapter').length;
        $('custom-count').max = count;
        $('custom-count').value = Math.min(Number($('custom-count').value) || 20, count);
        $('custom-available').textContent = `${count} câu có sẵn trong phạm vi này`;
        document.querySelectorAll('.quick-counts button').forEach(button => { button.disabled = Number(button.dataset.count) > count; });
        $('custom-form').querySelector('[type="submit"]').disabled = count === 0;
    }

    function showCustom() {
        fillChapters('custom-chapter');
        $('custom-count').value = 20;
        updateCustomCount();
        showScreen('screen-custom');
    }

    $('custom-chapter').addEventListener('change', updateCustomCount);
    document.querySelectorAll('.quick-counts button').forEach(button => button.addEventListener('click', () => {
        $('custom-count').value = button.dataset.count;
    }));
    $('custom-form').addEventListener('submit', event => {
        event.preventDefault();
        const count = Number($('custom-count').value);
        const questions = shuffle(chapterQuestions('custom-chapter')).slice(0, count);
        if (questions.length) showTimeConfig(questions, `Đề ngẫu nhiên ${count} câu`);
    });

    function showStatistics() {
        const subject = getSubject();
        const progress = storage.getProgress(subject.id);
        $('statistics-subject').textContent = subject.name;
        $('chapter-statistics').innerHTML = subject.chapters.map(chapter => {
            const questions = subject.questions.filter(q => q.chapter === chapter.id);
            const reviewed = questions.filter(q => progress[q.id]);
            const correct = reviewed.filter(q => progress[q.id].correct).length;
            const accuracy = reviewed.length ? `${Math.round(correct / reviewed.length * 100)}%` : '—';
            return `<article class="chapter-stat-row"><div class="chapter-stat-title"><h2>${escapeHtml(chapter.name)}</h2><p class="muted">${reviewed.length}/${questions.length} câu đã ôn</p><progress max="${questions.length || 1}" value="${reviewed.length}" aria-label="Tiến độ ${escapeHtml(chapter.name)}"></progress></div><div class="chapter-stat-values"><div><strong>${accuracy}</strong><span>Tỷ lệ đúng</span></div><div><strong>${reviewed.length - correct}</strong><span>Câu sai</span></div></div><button class="btn-secondary" data-study-chapter="${chapter.id}" ${questions.length ? '' : 'disabled'}>Ôn chương<i data-lucide="arrow-right" aria-hidden="true"></i></button></article>`;
        }).join('');
        showScreen('screen-statistics');
    }

    $('chapter-statistics').addEventListener('click', event => {
        const button = event.target.closest('[data-study-chapter]');
        if (!button) return;
        const id = Number(button.dataset.studyChapter);
        showTimeConfig(shuffle(getSubject().questions.filter(q => q.chapter === id)), `Chương ${id}`);
    });

    function renderBank() {
        const subject = getSubject();
        const group = $('bank-filter').value;
        const filter = group === 'all' ? null : new Set(questionGroups(subject)[group].map(q => q.id));
        const term = normalizeSearch($('bank-search').value.trim());
        const bookmarks = new Set(storage.getBookmarks(subject.id));
        bankQuestions = chapterQuestions('bank-chapter').filter(q => (!filter || filter.has(q.id)) && normalizeSearch([q.text, ...q.options, q.explanation].join(' ')).includes(term));
        const pages = Math.max(1, Math.ceil(bankQuestions.length / PAGE_SIZE));
        bankPage = Math.min(bankPage, pages - 1);
        $('bank-count').textContent = `${bankQuestions.length} câu hỏi`;
        $('bank-page').textContent = `${bankPage + 1} / ${pages}`;
        $('bank-prev').disabled = bankPage === 0;
        $('bank-next').disabled = bankPage >= pages - 1;
        $('btn-bank-practice').disabled = !bankQuestions.length;
        $('bank-list').innerHTML = bankQuestions.slice(bankPage * PAGE_SIZE, (bankPage + 1) * PAGE_SIZE).map(q => {
            const marked = bookmarks.has(q.id);
            return `<article class="bank-question"><div class="bank-question-header"><p class="muted">Chương ${q.chapter}</p><button class="btn-secondary btn-icon bookmark-button" data-bookmark="${escapeHtml(q.id)}" aria-label="${marked ? 'Bỏ đánh dấu' : 'Đánh dấu'} câu hỏi" aria-pressed="${marked}" title="${marked ? 'Bỏ đánh dấu' : 'Đánh dấu câu hỏi'}"><i data-lucide="bookmark" aria-hidden="true"></i></button></div><h3>${escapeHtml(q.text)}</h3><details><summary>Đáp án và giải thích</summary><ol type="A" class="bank-options">${q.options.map((option, i) => `<li class="${i === q.answer ? 'bank-correct' : ''}">${escapeHtml(option)}${i === q.answer ? ' (Đáp án đúng)' : ''}</li>`).join('')}</ol><p class="muted">${escapeHtml(q.explanation)}</p></details></article>`;
        }).join('') || '<p class="empty-state">Không tìm thấy câu hỏi phù hợp.</p>';
        refreshIcons();
    }

    function showBank() {
        fillChapters('bank-chapter');
        $('bank-search').value = '';
        $('bank-filter').value = 'all';
        bankPage = 0;
        renderBank();
        showScreen('screen-bank');
    }

    for (const id of ['bank-search', 'bank-chapter', 'bank-filter']) {
        $(id).addEventListener(id === 'bank-search' ? 'input' : 'change', () => { bankPage = 0; renderBank(); });
    }
    $('bank-prev').addEventListener('click', () => { bankPage--; renderBank(); $('bank-list').scrollIntoView({ block: 'start' }); });
    $('bank-next').addEventListener('click', () => { bankPage++; renderBank(); $('bank-list').scrollIntoView({ block: 'start' }); });
    $('bank-list').addEventListener('click', event => {
        const button = event.target.closest('[data-bookmark]');
        if (!button) return;
        try {
            storage.toggleBookmark(getSubject().id, button.dataset.bookmark);
            renderBank();
            [...$('bank-list').querySelectorAll('[data-bookmark]')].find(item => item.dataset.bookmark === button.dataset.bookmark)?.focus({ preventScroll: true });
        } catch { alert('Không thể lưu đánh dấu. Vui lòng kiểm tra bộ nhớ trình duyệt.'); }
    });
    $('btn-bank-practice').addEventListener('click', () => showTimeConfig(shuffle([...bankQuestions]), 'Câu hỏi đã lọc'));

    function setFlashFlipped(flipped) {
        flashFlipped = flipped;
        flashCard.classList.toggle('is-flipped', flipped);
        flashCard.setAttribute('aria-pressed', String(flipped));
        flashCard.setAttribute('aria-describedby', flipped ? 'flash-answer-text flash-explanation' : 'flash-question');
        $('flash-front').setAttribute('aria-hidden', String(flipped));
        $('flash-front').inert = flipped;
        $('flash-answer').setAttribute('aria-hidden', String(!flipped));
        $('flash-answer').inert = !flipped;
        $('flash-forgot').disabled = !flipped;
        $('flash-known').disabled = !flipped;
    }

    function resetFlashDrag() {
        flashPointer = null;
        flashCard.classList.remove('dragging');
        flashCard.style.removeProperty('--flash-drag');
        flashCard.style.removeProperty('--flash-tilt');
    }

    function renderFlashcard() {
        resetFlashDrag();
        flashCard.classList.add('resetting');
        setFlashFlipped(false);
        // Commit the front face before enabling the next flip animation.
        void flashCard.offsetWidth;
        flashCard.classList.remove('resetting');
        const question = flashQuestions[flashIndex];
        $('flash-content').classList.toggle('hidden', !question);
        $('flash-empty').classList.toggle('hidden', Boolean(question));
        $('flash-navigation').classList.toggle('hidden', !flashQuestions.length);
        $('flash-prev').disabled = flashIndex === 0;
        $('flash-next').disabled = !question;
        if (!question) {
            $('flash-empty').textContent = flashQuestions.length ? `Đã xem hết ${flashQuestions.length} thẻ, tự đánh giá ${flashRatings.size} thẻ.` : 'Không có thẻ trong nhóm này.';
            return;
        }
        $('flash-count').textContent = `Thẻ ${flashIndex + 1} / ${flashQuestions.length}`;
        $('flash-progress').max = flashQuestions.length;
        $('flash-progress').value = flashIndex;
        $('flash-question').innerHTML = formatQuestionMarkup(question.text);
        $('flash-answer-text').textContent = question.options[question.answer];
        $('flash-explanation').textContent = question.explanation || '';
        $('flash-front').scrollTop = 0;
        $('flash-answer').scrollTop = 0;
    }

    function restartFlashcards() {
        const subject = getSubject();
        const group = $('flash-group').value;
        flashQuestions = shuffle([...(group === 'all' ? subject.questions : questionGroups(subject)[group])]);
        flashIndex = 0;
        flashRatings.clear();
        renderFlashcard();
    }

    function showFlashcards() {
        $('flash-group').value = 'all';
        restartFlashcards();
        showScreen('screen-flashcards');
    }

    $('flash-group').addEventListener('change', restartFlashcards);
    $('flash-restart').addEventListener('click', restartFlashcards);
    flashCard.addEventListener('click', event => {
        const ignoreClick = suppressFlashClick && event.detail > 0;
        suppressFlashClick = false;
        if (ignoreClick) return;
        setFlashFlipped(!flashFlipped);
    });

    function moveFlashcard(direction) {
        const next = flashIndex + direction;
        if (next < 0 || next > flashQuestions.length) return;
        flashIndex = next;
        renderFlashcard();
        if (flashIndex < flashQuestions.length) flashCard.focus({ preventScroll: true });
        else $('flash-empty').focus({ preventScroll: true });
    }

    flashCard.addEventListener('keydown', event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        moveFlashcard(event.key === 'ArrowLeft' ? -1 : 1);
    });
    flashCard.addEventListener('pointerdown', event => {
        if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        suppressFlashClick = false;
        flashPointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, axis: null };
        flashCard.setPointerCapture(event.pointerId);
    });
    flashCard.addEventListener('pointermove', event => {
        if (flashPointer?.id !== event.pointerId) return;
        const dx = event.clientX - flashPointer.x;
        const dy = event.clientY - flashPointer.y;
        if (!flashPointer.axis && Math.hypot(dx, dy) > 8) {
            flashPointer.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        }
        if (flashPointer.axis !== 'x') return;
        event.preventDefault();
        flashPointer.moved = true;
        flashCard.classList.add('dragging');
        const offset = Math.max(-120, Math.min(120, dx));
        flashCard.style.setProperty('--flash-drag', `${offset}px`);
        flashCard.style.setProperty('--flash-tilt', `${offset / 30}deg`);
    });
    flashCard.addEventListener('pointerup', event => {
        if (flashPointer?.id !== event.pointerId) return;
        const dx = event.clientX - flashPointer.x;
        const dy = event.clientY - flashPointer.y;
        suppressFlashClick = flashPointer.moved || Math.hypot(dx, dy) > 10;
        const horizontalSwipe = flashPointer.axis === 'x';
        const swipe = Math.abs(dx) >= Math.min(64, flashCard.clientWidth * 0.2) && Math.abs(dx) > Math.abs(dy) * 1.2;
        resetFlashDrag();
        if (horizontalSwipe && swipe) moveFlashcard(dx < 0 ? 1 : -1);
    });
    for (const eventName of ['pointercancel', 'lostpointercapture']) {
        flashCard.addEventListener(eventName, () => {
            if (!flashPointer) return;
            suppressFlashClick = true;
            resetFlashDrag();
        });
    }
    function advanceFlashcard(correct) {
        const question = flashQuestions[flashIndex];
        if (!question || !flashFlipped) return;
        if (flashRatings.get(question.id) !== correct) {
            recordReview(getSubject().id, question.id, correct);
            flashRatings.set(question.id, correct);
        }
        moveFlashcard(1);
    }
    $('flash-known').addEventListener('click', () => advanceFlashcard(true));
    $('flash-forgot').addEventListener('click', () => advanceFlashcard(false));
    $('flash-prev').addEventListener('click', () => moveFlashcard(-1));
    $('flash-next').addEventListener('click', () => moveFlashcard(1));
    document.querySelectorAll('.back-to-study').forEach(button => button.addEventListener('click', returnToMode));
    $('btn-stats').addEventListener('click', showStatistics);
    $('btn-bank').addEventListener('click', showBank);
    return { showCustom, showFlashcards };
}
