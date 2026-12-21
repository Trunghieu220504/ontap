import { loadSubjectData } from './storage.js';

let pendingUnlock = null;

function decodeBase64(value) {
    return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function decryptSubject(envelope, password) {
    if (envelope.version !== 1) throw new Error('Định dạng bộ câu hỏi không được hỗ trợ.');
    const material = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']
    );
    const key = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: decodeBase64(envelope.salt), iterations: 600000, hash: 'SHA-256' },
        material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']
    );
    const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: decodeBase64(envelope.iv) }, key, decodeBase64(envelope.ciphertext)
    );
    return JSON.parse(new TextDecoder().decode(plaintext));
}

export function unlockSubject(subject) {
    if (!subject.protected) return loadSubjectData(subject.dataFile);
    if (pendingUnlock) return pendingUnlock;

    const dialog = document.getElementById('subject-password-dialog');
    const form = document.getElementById('subject-password-form');
    const input = document.getElementById('subject-password');
    const error = document.getElementById('subject-password-error');
    const submit = document.getElementById('subject-password-submit');
    const toggle = document.getElementById('subject-password-toggle');
    const opener = document.activeElement;
    let unlocked = null;
    let closed = false;

    document.getElementById('subject-password-name').textContent = subject.name;
    form.reset();
    input.type = 'password';
    input.removeAttribute('aria-invalid');
    error.textContent = '';
    toggle.setAttribute('aria-pressed', 'false');
    toggle.setAttribute('aria-label', 'Hiện mật khẩu');
    toggle.title = 'Hiện mật khẩu';
    submit.disabled = false;
    submit.textContent = 'Mở bộ câu hỏi';

    const result = new Promise(resolve => {
        form.onsubmit = async event => {
            event.preventDefault();
            if (submit.disabled || !form.reportValidity()) return;
            submit.disabled = true;
            submit.textContent = 'Đang mở…';
            const password = input.value;
            error.textContent = '';
            input.removeAttribute('aria-invalid');
            try {
                if (!globalThis.crypto?.subtle) throw new Error('Vui lòng mở trang bằng HTTPS để nhập mật khẩu.');
                const response = await fetch(subject.dataFile);
                if (!response.ok) throw new Error('Không tải được bộ câu hỏi. Vui lòng thử lại.');
                const data = await decryptSubject(await response.json(), password);
                if (closed || !dialog.open) return;
                if (data.id !== subject.id || !Array.isArray(data.questions)) throw new Error('Dữ liệu bộ câu hỏi không hợp lệ.');
                unlocked = data;
                dialog.close();
            } catch (failure) {
                if (closed || !dialog.open) return;
                error.textContent = failure.name === 'OperationError'
                    ? 'Mật khẩu không đúng. Vui lòng thử lại.' : failure.message;
                input.setAttribute('aria-invalid', 'true');
                input.focus();
                input.select();
            } finally {
                if (!closed) {
                    submit.disabled = false;
                    submit.textContent = 'Mở bộ câu hỏi';
                }
            }
        };
        toggle.onclick = () => {
            const visible = input.type === 'password';
            input.type = visible ? 'text' : 'password';
            toggle.setAttribute('aria-pressed', String(visible));
            toggle.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
            toggle.title = toggle.getAttribute('aria-label');
        };
        document.getElementById('subject-password-cancel').onclick = () => dialog.close();
        dialog.addEventListener('close', () => {
            closed = true;
            input.value = '';
            form.onsubmit = null;
            pendingUnlock = null;
            opener?.focus();
            resolve(unlocked);
        }, { once: true });
        dialog.showModal();
    });
    pendingUnlock = result;
    return result;
}
