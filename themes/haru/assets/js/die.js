(() => {
    const slot = document.querySelector('.die-slot');
    const reset = slot.querySelector('.dice-reset');
    const template = slot.querySelector('.die');
    const dice = new Set();
    let frame = 0;
    // roll() saves a one-shot callback to settle the chosen value if reflow
    // interrupts the throw. On a natural one, implode() replaces it with
    // just the pending removal or relocation. Normal completion clears it,
    // and reset or restart discards it. reflow() must cancel the frame and
    // clear the callback before invoking it so no effect runs twice.
    let completePending;
    const status = slot.querySelector('[role="status"]');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const turn = 2 * Math.PI;

    // Face-on icosahedron: four alternating rings of three vertices.
    const vertices = Array.from({ length: 12 }, (_, i) => {
        const ring = Math.floor(i / 3);
        const z = [.79465, .18759, -.18759, -.79465][ring];
        const radius = Math.sqrt(1 - z * z);
        const angle = (i % 3 + (ring % 2) / 2) * turn / 3 - turn / 4;
        return [radius * Math.cos(angle), radius * Math.sin(angle), z];
    });
    const faces = [[0, 1, 2], [11, 10, 9]];
    for (let row = 0; row < 3; row++) {
        for (let i = 0; i < 3; i++) {
            const a = row * 3 + i;
            const b = row * 3 + (i + 1) % 3;
            const c = row % 2 ? b + 3 : a + 3;
            faces.push([a, c, b], [a + 3, b + 3, row % 2 ? a : b]);
        }
    }
    // Rotate about the axis perpendicular to the throw, then project onto the page.
    function draw(die, angle, direction) {
        const panels = die.querySelector('.facets').children;
        const dx = Math.cos(direction), dy = Math.sin(direction);
        const sin = Math.sin(angle), cos = Math.cos(angle);
        const points = vertices.map(([x, y, z]) => {
            const along = x * dx + y * dy;
            const shift = along * (cos - 1) + z * sin;
            const scale = 23 / (1 - .3 * (z * cos - along * sin));
            return [(x + dx * shift) * scale, (y + dy * shift) * scale];
        });
        faces.forEach(([a, b, c], i) => {
            const [[x, y], [u, v], [s, t]] = [points[a], points[b], points[c]];
            const area = (u - x) * (t - y) - (v - y) * (s - x);
            const panel = panels[i];
            panel.style.display = area > 0 ? '' : 'none';
            if (area <= 0) return;
            panel.setAttribute('points', [x, y, u, v, s, t].join(' '));
            const light = 55 + area / 27 - (x + u + s + y + v + t) / 8;
            panel.setAttribute('fill', 'hsl(43 94% ' + light + '%)');
        });
    }

    // Model the top-left of each button as a moving point. Expand the solid
    // rectangles by one die so impact and free-space checks use the same edges.
    function freeSpace(size, moving) {
        const view = window.visualViewport;
        const gap = 4;
        const left = (view?.offsetLeft || 0) + gap;
        const top = (view?.offsetTop || 0) + gap;
        const right = left + (view?.width || document.documentElement.clientWidth) - size - 2 * gap;
        const bottom = top + (view?.height || window.innerHeight) - size - 2 * gap;
        const walls = [];
        function block(r) {
            if (!r.width || !r.height) return;
            walls.push({
                left: r.left - size - gap, right: r.right + gap,
                top: r.top - size - gap, bottom: r.bottom + gap
            });
        }
        // Wrap around the actual line endings, including inline links.
        const range = document.createRange();
        for (const el of document.querySelectorAll('.home-intro h1, .portrait-note, .home-body p, .home-contact p')) {
            range.selectNodeContents(el);
            for (const r of range.getClientRects()) block(r);
        }
        for (const el of document.querySelectorAll('.portrait, .portrait[aria-pressed="true"] .stamp, #theme-toggle, .home-projects a, .dice-reset')) {
            block(el.getBoundingClientRect());
        }
        const others = Array.from(dice).filter(die => die !== moving)
            .map(die => ({ die, rect: die.getBoundingClientRect() }));

        function fits(x, y) {
            return x >= left && y >= top && x <= right && y <= bottom &&
                others.every(({ rect }) => Math.hypot(x - rect.x, y - rect.y) >= size) &&
                walls.every(r => x <= r.left || x >= r.right || y <= r.top || y >= r.bottom);
        }

        // Try the edges of narrow free strips if random sampling missed them.
        function corners() {
            const xs = new Set([left, right]), ys = new Set([top, bottom]);
            for (const r of walls) {
                xs.add(r.left).add(r.right);
                ys.add(r.top).add(r.bottom);
            }
            const points = [];
            for (const x of xs) {
                for (const y of ys) {
                    if (fits(x, y)) points.push({ x, y });
                }
            }
            return points;
        }

        return { left, top, right, bottom, fits, corners, walls, others, size };
    }

    function aim(event, from) {
        const radius = from.width / 2;
        const dx = from.left + radius - event.clientX;
        const dy = from.top + radius - event.clientY;
        const offset = Math.hypot(dx, dy);
        // Keyboard activation and dead-centre hits have no preferred direction.
        const aimed = event.detail && offset >= 1;
        const power = aimed ? Math.min(1, offset / radius) : event.detail ? 0 : .5;
        const angle = aimed ? Math.atan2(dy, dx) + (Math.random() - .5) * .26 : Math.random() * turn;
        const distance = (42 + power * 132) * (.9 + Math.random() * .2);
        return { angle, distance, duration: 540 - power * 140 + Math.random() * 40 };
    }

    // Sweep each leg, including the distance between frames, to catch fast
    // throws. Only count faces we're approaching, so we can exit the reset slot.
    function firstHit(from, dx, dy, distance, space) {
        let hit;
        function consider(d, nx, ny, die) {
            if (d < -.001 || d > distance) return;
            distance = Math.max(0, d);
            hit = { distance, nx, ny, die };
        }
        if (dx) consider(((dx > 0 ? space.right : space.left) - from.x) / dx, -Math.sign(dx), 0);
        if (dy) consider(((dy > 0 ? space.bottom : space.top) - from.y) / dy, 0, -Math.sign(dy));
        for (const r of space.walls) {
            if (dx) {
                const d = ((dx > 0 ? r.left : r.right) - from.x) / dx;
                const y = from.y + d * dy;
                if (y >= r.top && y <= r.bottom) consider(d, -Math.sign(dx), 0);
            }
            if (dy) {
                const d = ((dy > 0 ? r.top : r.bottom) - from.y) / dy;
                const x = from.x + d * dx;
                if (x >= r.left && x <= r.right) consider(d, 0, -Math.sign(dy));
            }
        }
        // Two dice touch when their centres are one diameter apart.
        for (const { die, rect } of space.others) {
            const x = rect.x - from.x, y = rect.y - from.y;
            const along = x * dx + y * dy, across = x * dy - y * dx;
            if (along <= 0 || Math.abs(across) >= space.size) continue;
            const d = Math.max(0, along - Math.sqrt(space.size ** 2 - across ** 2));
            consider(d, (d * dx - x) / space.size, (d * dy - y) / space.size, die);
        }
        return hit;
    }

    function trajectory(from, angle, speed, space) {
        let dx = Math.cos(angle), dy = Math.sin(angle);
        const path = [{ x: from.x, y: from.y, time: 0 }];
        // Time here runs from zero to one. Each rebound spends part of the
        // remaining time and loses energy. Limit zero-length corner contacts.
        for (let i = 0; i < 16; i++) {
            const p = path.at(-1);
            const distance = speed * (1 - p.time);
            const hit = firstHit(p, dx, dy, distance, space);
            const length = hit ? Math.max(0, hit.distance - .05) : distance;
            const x = p.x + length * dx, y = p.y + length * dy;
            const time = hit ? p.time + hit.distance / speed : 1;
            path.push({ x, y, time, die: hit?.die });
            if (!hit || distance - length < 1) break;
            const dot = dx * hit.nx + dy * hit.ny;
            dx -= 2 * dot * hit.nx;
            dy -= 2 * dot * hit.ny;
            speed *= .84;
        }
        const end = path.at(-1);
        end.time = 1;
        if (space.fits(end.x, end.y)) return path;
    }

    function planThrow(die, from, shot, first) {
        const space = freeSpace(from.width, die);
        // Clear the reset button on launch, even for a centre click. If the
        // footer is tight, search neighbouring angles for an open exit.
        const distance = first ? Math.max(shot.distance, from.width * 1.65) : shot.distance;
        for (let i = 0; i < 36; i++) {
            const offset = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * turn / 36;
            const path = trajectory(from, shot.angle + offset, distance, space);
            if (path) return path;
        }
    }

    // A bonus die appears beside its parent. A natural one travels farther.
    function placement(from, moving) {
        const { left, top, right, bottom, fits, corners } = freeSpace(from.width, moving);
        if (!moving) {
            const angle = Math.random() * turn;
            for (let i = 0; i < 24; i++) {
                const a = angle + turn * i / 24;
                const d = from.width * (1.7 + Math.random() * .8);
                const x = from.x + Math.cos(a) * d, y = from.y + Math.sin(a) * d;
                if (fits(x, y)) return { x, y };
            }
        }
        const separation = moving ? Math.hypot(right - left, bottom - top) * .3 : from.width;
        let best, farthest = 0;
        function consider(x, y) {
            const distance = Math.hypot(x - from.x, y - from.y);
            if (distance > farthest && fits(x, y)) {
                best = { x, y };
                farthest = distance;
            }
        }
        for (let i = 0; i < 120 && farthest < separation; i++) {
            consider(left + Math.random() * (right - left), top + Math.random() * (bottom - top));
        }
        if (farthest < separation) {
            for (const { x, y } of corners()) consider(x, y);
        }
        return best;
    }

    function move(die, { x, y }, home = slot.getBoundingClientRect()) {
        die.style.transform = 'translate(' + (x - home.left) + 'px,' + (y - home.top) + 'px)';
    }

    function burst(die) {
        for (let i = 0; i < 12; i++) {
            const spark = document.createElement('span');
            spark.className = 'spark';
            spark.setAttribute('aria-hidden', 'true');
            die.append(spark);
            const angle = 'rotate(' + i * 30 + 'deg) ';
            const animation = spark.animate([
                { transform: angle + 'translateX(18px) scale(.25)' },
                { transform: angle + 'translateX(32px) scale(1.3)', opacity: 1, offset: .35 },
                { transform: angle + 'translateX(' + (44 + Math.random() * 24) + 'px) scale(0)', opacity: 0 }
            ], { duration: 650, easing: 'ease-out' });
            animation.onfinish = () => spark.remove();
        }
    }

    function finish(die) {
        frame = 0;
        completePending = null;
        delete die.dataset.rolling;
        die.querySelector('.die-face').style.transform = '';
    }

    function implode(die, start) {
        const icon = die.querySelector('.die-face');
        function vanish() {
            if (dice.size > 1) {
                finish(die);
                removeDie(die);
                return true;
            }
            const point = placement(die.getBoundingClientRect(), die);
            if (point) move(die, point);
            return false;
        }
        if (reduced.matches || start === null) {
            if (!vanish()) finish(die);
            return;
        }

        // The one was already announced. Only the disappearance is pending.
        completePending = () => { vanish(); };
        let moved = false;
        function tick(now) {
            const elapsed = Math.max(0, now - start);
            let scale;
            if (elapsed < 600) {
                scale = 1 + .18 * (elapsed / 600) ** 2;
            } else if (elapsed < 740) {
                scale = 1.18 * (1 - ((elapsed - 600) / 140) ** 2);
            } else if (!moved) {
                // Relocate while invisible, even if a slow frame skipped zero.
                moved = true;
                completePending = null;
                if (vanish()) return;
                scale = 0;
            } else if (elapsed < 920) {
                scale = 1 - ((920 - elapsed) / 180) ** 3;
            } else {
                finish(die);
                return;
            }
            icon.style.transform = 'scale(' + scale + ')';
            frame = requestAnimationFrame(tick);
        }
        frame = requestAnimationFrame(tick);
    }

    function showFace(die, value) {
        die.querySelector('.die-face').dataset.value = value;
        const number = Array.from(dice).indexOf(die) + 1;
        die.setAttribute('aria-label', 'Roll a twenty-sided die, die ' + number + ', showing ' + value);
    }

    function removeDie(die) {
        dice.delete(die);
        if (document.activeElement === die) dice.values().next().value.focus({ preventScroll: true });
        die.remove();
        for (const other of dice) showFace(other, other.querySelector('.die-face').dataset.value);
    }

    function addDie(point) {
        const die = template.cloneNode(true);
        // Keep Reset next in the tab order after the last die.
        reset.before(die);
        if (point) move(die, point);
        dice.add(die);
        const facets = die.querySelector('.facets');
        for (const face of faces) {
            facets.append(document.createElementNS('http://www.w3.org/2000/svg', 'polygon'));
        }
        draw(die, 0, 0);
        showFace(die, 2 + Math.floor(Math.random() * 18));
        die.addEventListener('click', roll);
        if (point && !reduced.matches) {
            die.querySelector('.die-face').animate([
                { transform: 'scale(0)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }
            ], { duration: 260, easing: 'ease-out' });
        }
        return die;
    }

    function settle(die, value, now) {
        const end = die.getBoundingClientRect();
        if (end.top < 0 || end.bottom > window.innerHeight) {
            const point = placement(end, die);
            if (point) move(die, point);
        }
        showFace(die, value);
        let message = 'You rolled ' + value;
        if (value === 1 || value === 20) {
            die.dataset.critical = value;
            if (!reduced.matches && now !== null) burst(die);
            if (value === 1) {
                message = dice.size > 1 ? 'Natural one! Die lost.' : 'Natural one! Last die relocated.';
                die.dataset.rolling = 'implode';
                implode(die, now);
            } else {
                message = 'Natural twenty!';
                const point = placement(die.getBoundingClientRect());
                if (point) {
                    addDie(point);
                    message += ' A new die appeared.';
                }
            }
        }
        if (value !== 1) finish(die);
        return message;
    }

    function roll(event) {
        if (frame || reset.disabled) return;
        const die = event.currentTarget;
        die.querySelectorAll('.spark').forEach(spark => spark.remove());
        die.removeAttribute('data-critical');
        const value = event.shiftKey ? 20 : event.metaKey ? 1 : 1 + Math.floor(Math.random() * 20);
        const first = reset.hidden;
        reset.hidden = false;
        slot.dataset.started = '';
        let from = die.getBoundingClientRect();
        const shot = aim(event, from);
        let path = planThrow(die, from, shot, first);
        if (!path && first) {
            slot.scrollIntoView({ block: 'center', behavior: 'instant' });
            from = die.getBoundingClientRect();
            path = planThrow(die, from, shot, first);
        }
        if (!path) {
            const point = placement(from, die);
            if (point) move(die, point);
            else if (first) return restart();
            status.textContent = settle(die, value, performance.now());
            return;
        }
        const home = slot.getBoundingClientRect();
        const start = performance.now();
        // Carry the initial spin through impacts so a ricochet never snaps
        // the orientation of the visible facets to a new axis.
        const spin = Math.atan2(path[1].y - from.y, path[1].x - from.x);
        let leg = 1;
        status.textContent = '';
        die.dataset.rolling = 'throw';
        // Reflow invalidates the trajectory, but the result is already chosen.
        completePending = () => settle(die, value, null);

        function tick(now) {
            const t = reduced.matches ? 1 : Math.min(1, Math.max(0, (now - start) / shot.duration));
            const ease = 1 - (1 - t) ** 2;
            while (leg < path.length - 1 && ease >= path[leg].time) {
                const struck = path[leg++].die;
                if (struck && !reduced.matches) {
                    struck.querySelector('.die-face').animate([
                        { transform: 'rotate(0)' }, { transform: 'rotate(11deg)' },
                        { transform: 'rotate(-6deg)' }, { transform: 'rotate(0)' }
                    ], { duration: 230 });
                }
            }
            const a = path[leg - 1], b = path[leg];
            const progress = (ease - a.time) / (b.time - a.time || 1);
            const x = a.x + (b.x - a.x) * progress;
            const y = a.y + (b.y - a.y) * progress;
            move(die, { x, y }, home);
            draw(die, turn * ease, spin);
            if (t < 1) frame = requestAnimationFrame(tick);
            else status.textContent = settle(die, value, now);
        }
        frame = requestAnimationFrame(tick);
    }

    function replaceDice() {
        for (const die of dice) die.remove();
        dice.clear();
        delete slot.dataset.started;
        status.textContent = '';
        return addDie();
    }

    function restart() {
        cancelAnimationFrame(frame);
        frame = 0;
        completePending = null;
        const hadFocus = slot.contains(document.activeElement);
        reset.hidden = true;
        updateArrow();
        const fresh = replaceDice();
        if (hadFocus) fresh.focus({ preventScroll: true });
    }

    const arrow = reset.querySelector('svg');
    const turnDuration = 750;
    let spin, rewind;
    let rewindFrom = 0;
    let hovering = false;

    function updateArrow(event) {
        if (event?.type === 'pointerenter') hovering = event.pointerType !== 'touch';
        if (event?.type === 'pointerleave' || reset.hidden) hovering = false;
        if (reset.hidden || reduced.matches) {
            spin?.cancel();
            rewind?.cancel();
            spin = rewind = null;
            return;
        }

        if (reset.disabled || hovering || reset.matches(':focus-visible')) {
            if (spin) return;
            // Resume from the visible angle if the pointer returns mid-rewind.
            const progress = rewind?.effect.getComputedTiming().progress ?? 1;
            rewind?.cancel();
            spin = arrow.animate({ transform: ['rotate(0turn)', 'rotate(1turn)'] }, {
                duration: turnDuration, iterations: Infinity
            });
            spin.currentTime = turnDuration * rewindFrom * (1 - progress);
        } else if (spin) {
            // Reverse only the unfinished turn, even after a long hover.
            rewindFrom = spin.effect.getComputedTiming().progress ?? 0;
            spin.cancel();
            spin = null;
            rewind = arrow.animate({ transform: ['rotate(' + rewindFrom + 'turn)', 'rotate(0turn)'] }, {
                duration: 100 + 100 * rewindFrom, easing: 'cubic-bezier(.2, 0, .2, 1)'
            });
        }
    }

    async function resetDice() {
        if (reset.disabled || reset.hidden) return;
        reset.disabled = true;
        updateArrow();
        cancelAnimationFrame(frame);
        frame = 0;
        completePending = null;

        if (!reduced.matches) {
            // Stagger the pops in shuffled order. Keep even a crowded board quick.
            const order = Array.from(dice);
            for (let i = order.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [order[i], order[j]] = [order[j], order[i]];
            }
            const gap = Math.min(80, 480 / Math.max(1, order.length - 1));
            const pops = order.map((die, index) => {
                const icon = die.querySelector('.die-face');
                die.dataset.rolling = '';
                die.querySelectorAll('.spark').forEach(spark => spark.remove());
                for (const animation of icon.getAnimations()) animation.cancel();
                draw(die, 0, 0);
                return icon.animate([
                    { transform: icon.style.transform || 'scale(1)' }, { transform: 'scale(0)' }
                ], {
                    delay: index ? gap * (index + Math.random() * .35) : 0,
                    duration: 145, easing: 'ease-in', fill: 'forwards'
                }).finished;
            });
            await Promise.all(pops);
        }

        const fresh = replaceDice();
        if (!reduced.matches) {
            fresh.dataset.rolling = '';
            await fresh.querySelector('.die-face').animate([
                { transform: 'scale(0)' }, { transform: 'scale(1)' }
            ], { duration: 180, easing: 'ease-out' }).finished;
            finish(fresh);
        }
        reset.hidden = true;
        reset.disabled = false;
        updateArrow();
        // Disabling Reset can put focus on the body. Respect a subsequent Tab away.
        if (document.activeElement === document.body || slot.contains(document.activeElement)) {
            fresh.focus({ preventScroll: true });
        }
        status.textContent = 'Dice reset.';
    }

    function reflow() {
        if (reset.hidden || reset.disabled) return;
        cancelAnimationFrame(frame);
        const complete = completePending;
        completePending = null;
        // Announce the roll and any space-related changes together.
        const result = complete?.();
        const count = dice.size;
        for (const die of dice) {
            finish(die);
            die.querySelectorAll('.spark').forEach(spark => spark.remove());
            draw(die, 0, 0);
            const from = die.getBoundingClientRect();
            if (freeSpace(from.width, die).fits(from.x, from.y)) continue;
            const point = placement(from, die);
            if (point) move(die, point);
            else if (dice.size > 1) removeDie(die);
            else {
                restart();
                status.textContent = (result ? result + ' ' : '') + 'Not enough room. Dice reset.';
                return;
            }
        }
        if (dice.size < count) {
            status.textContent = (result ? result + ' ' : '') + 'Space limited. ' +
                (dice.size === 1 ? 'One die remains.' : dice.size + ' dice remain.');
        } else if (result) status.textContent = result;
    }

    template.remove();
    slot.hidden = false;
    addDie();
    reset.addEventListener('click', resetDice);

    for (const event of ['pointerenter', 'pointerleave', 'focus', 'blur']) {
        reset.addEventListener(event, updateArrow);
    }
    reduced.addEventListener('change', updateArrow);
    window.addEventListener('resize', reflow);
    window.visualViewport?.addEventListener('resize', reflow);
    const layout = new ResizeObserver(reflow);
    layout.observe(document.querySelector('article'));
    layout.observe(document.querySelector('.portrait-note'));
})();
