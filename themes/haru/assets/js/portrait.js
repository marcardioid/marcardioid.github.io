(() => {
    const portrait = document.querySelector('.portrait');
    const note = document.querySelector('.portrait-note');
    if (new URLSearchParams(location.search).get('stamp') === 'planet') {
        portrait.querySelector('.astronaut').remove();
    }
    portrait.disabled = false;

    portrait.addEventListener('click', () => {
        const showStamp = note.hidden;
        portrait.setAttribute('aria-pressed', String(showStamp));
        note.hidden = !showStamp;
        if (showStamp) portrait.setAttribute('aria-describedby', note.id);
        else portrait.removeAttribute('aria-describedby');
    });
})();
