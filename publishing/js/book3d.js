/* ──────────────────────────────────────────────────────────────
   Розгорнута книжка видавництва — та сама сцена, що й у зінів:
   справжній three.js замість CSS-куба. Аркуші перегортаються
   нескінченно, на десктопі їх можна «прокручувати» мишею.
   ────────────────────────────────────────────────────────────── */

import * as THREE from '/publishing/peeping3d/vendor/three.module.js';

/* розміри сторінки в умовних одиницях сцени */
const W = 2.05;           // ширина однієї сторінки
const H = 2.85;           // висота
const T = 0.17;           // товщина половини стосу
const LEAVES = 3;         // аркушів у «каруселі»
const CYCLE = 4.2;        // секунд на цикл одного аркуша
const FLIGHT = 0.42;      // яку частину циклу аркуш летить (решту лежить ліворуч)

/* ── Текстури сторінок ─────────────────────────────────────── */

/** Намальована сторінка: логотип, вихідні дані й тінь біля корінця.
 *  gutter: 'left' | 'right' — з якого боку корінець. */
function makePage(logo, { gutter, text }) {
    const w = 620, h = 860;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');

    g.fillStyle = '#fdfdfc';
    g.fillRect(0, 0, w, h);

    if (text) {
        if (logo) {
            const lw = 128, lh = lw * (logo.naturalHeight / logo.naturalWidth);
            g.drawImage(logo, (w - lw) / 2, h * 0.17, lw, lh);
        }

        g.fillStyle = '#111';
        g.textAlign = 'center';
        g.textBaseline = 'alphabetic';
        try { g.letterSpacing = '2.5px'; } catch { }

        g.font = '600 31px "Director UA Variable", monospace';
        const lines = ['ВИДАВНИЦТВО', 'АРТПРОЄКТУ', '«ІДІ НАХУЙ»'];
        lines.forEach((s, i) => g.fillText(s, w / 2, h * 0.455 + i * 42));

        g.font = '400 28px "Director UA Variable", monospace';
        g.fillText('Київ, 2026', w / 2, h * 0.70);
    }

    /* тінь у корінці — саме вона читається як згин розвороту */
    const x0 = gutter === 'right' ? w : 0;
    const x1 = gutter === 'right' ? w - w * 0.17 : w * 0.17;
    const grad = g.createLinearGradient(x0, 0, x1, 0);
    grad.addColorStop(0, 'rgba(60,58,56,0.30)');
    grad.addColorStop(0.35, 'rgba(60,58,56,0.09)');
    grad.addColorStop(1, 'rgba(60,58,56,0)');
    g.fillStyle = grad;
    g.fillRect(Math.min(x0, x1), 0, w * 0.17, h);

    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
}

/** Зріз стосу: тонкі лінії окремих аркушів. */
function makeEdge() {
    const n = 256;
    const c = document.createElement('canvas');
    c.width = n; c.height = 8;
    const g = c.getContext('2d');
    g.fillStyle = '#f6f5f2';
    g.fillRect(0, 0, n, 8);
    for (let x = 0; x < n; x += 2) {
        g.fillStyle = `rgba(150,146,140,${0.10 + 0.16 * Math.random()})`;
        g.fillRect(x, 0, 1, 8);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
}

/* ── Вигин аркуша у вертексному шейдері ────────────────────────
   Аркуш шарнірний по лінії x = 0 і тягнеться до x = W.
   uAmp піднімає його над площиною: трохи дугою по всій довжині
   плюс підйом вільного краю — так папір і поводиться. ───────── */
function bendable(material) {
    material.userData.uAmp = { value: 0 };
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uAmp = material.userData.uAmp;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                uniform float uAmp;
                const float PGW = ${W.toFixed(4)};
                float curl(float u) { return sin(u * 3.14159265) * 0.72 + u * u * 0.46; }
                float curlD(float u) { return cos(u * 3.14159265) * 3.14159265 * 0.72 + u * 0.92; }`)
            .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
                if (abs(uAmp) > 0.0005) {
                    float u = clamp(position.x / PGW, 0.0, 1.0);
                    float d = uAmp * curlD(u) / PGW;
                    objectNormal = normalize(vec3(-d * objectNormal.z, objectNormal.y, objectNormal.z));
                }`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                if (abs(uAmp) > 0.0005) {
                    float u = clamp(transformed.x / PGW, 0.0, 1.0);
                    transformed.z += uAmp * curl(u);
                }`);
    };
    return material;
}

/* ═══════════════════════════════════════════════════════════ */

export class Book {
    constructor(canvas, { onReady } = {}) {
        this.canvas = canvas;
        this.onReady = onReady || (() => { });

        this.renderer = new THREE.WebGLRenderer({
            canvas, antialias: true, alpha: true, powerPreference: 'low-power',
        });
        this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        this.renderer.toneMapping = THREE.NoToneMapping;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(16, 1, 1, 40);
        this.camera.position.set(0, 0, 13);

        this.book = new THREE.Group();
        this.scene.add(this.book);

        this.time = 0;
        this.scrub = null;        // 0..1 поки курсор над книжкою
        this.leaves = [];

        this._lights();
        this.ready = this._build();
    }

    _lights() {
        this.scene.add(new THREE.HemisphereLight(0xffffff, 0xdedcd8, 2.0));

        const key = new THREE.DirectionalLight(0xfffdfa, 2.5);
        key.position.set(-2.6, 3.2, 5.0);
        this.scene.add(key);

        const fill = new THREE.DirectionalLight(0xffffff, 0.8);
        fill.position.set(3.6, -2.0, 3.0);
        this.scene.add(fill);

        /* контровий — показує звороти аркушів у польоті */
        const rim = new THREE.DirectionalLight(0xffffff, 0.9);
        rim.position.set(1.0, 1.6, -4.0);
        this.scene.add(rim);
    }

    async _build() {
        /* шрифт і логотип: без них сторінка намалюється порожньою */
        const logo = await new Promise((res) => {
            const img = new Image();
            img.onload = () => res(img);
            img.onerror = () => res(null);
            img.src = '/publishing/logo_publishing.png';
        });
        try { await document.fonts?.ready; } catch { }

        const title = makePage(logo, { gutter: 'right', text: true });
        const blank = makePage(null, { gutter: 'left', text: false });
        const edge = makeEdge();

        const paper = (map, bend) => {
            const m = new THREE.MeshStandardMaterial({
                map, color: 0xffffff, roughness: 0.94, metalness: 0,
            });
            return bend ? bendable(m) : m;
        };

        /* ── два стоси: ліворуч перегорнуте, праворуч іще ні ── */
        const sideMat = (rx, ry) => {
            const t = edge.clone();
            t.needsUpdate = true;
            t.repeat.set(rx, ry);
            return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
        };
        const backMat = new THREE.MeshStandardMaterial({ color: 0xe9e7e2, roughness: 0.95 });

        const block = (titleTex) => new THREE.Mesh(
            new THREE.BoxGeometry(W, H, T),
            [
                sideMat(1, 10), sideMat(1, 10),      // ±X — передній зріз
                sideMat(8, 1), sideMat(8, 1),        // ±Y — верх і низ стосу
                new THREE.MeshStandardMaterial({ map: titleTex, roughness: 0.94 }),
                backMat,
            ]
        );

        const left = block(title);
        left.position.set(-W / 2, 0, -T / 2);
        this.book.add(left);

        const right = block(blank);
        right.position.set(W / 2, 0, -T / 2);
        this.book.add(right);

        /* ── аркуші в польоті ── */
        const geo = new THREE.PlaneGeometry(W, H, 36, 2);
        geo.translate(W / 2, 0, 0);          // шарнір у x = 0

        for (let i = 0; i < LEAVES; i++) {
            const pivot = new THREE.Group();
            pivot.position.z = 0.004 + i * 0.0035;
            this.book.add(pivot);

            const front = new THREE.Mesh(geo, paper(blank.clone(), true));
            pivot.add(front);

            /* зворот: той самий аркуш, розвернутий на 180° — тому вигин
               дзеркальний, а текст знову читається, коли сторінка ліворуч */
            const back = new THREE.Mesh(geo, paper(title.clone(), true));
            back.rotation.y = Math.PI;
            back.position.x = W;
            pivot.add(back);

            this.leaves.push({
                pivot,
                a: 0,
                amp: [front.material.userData.uAmp, back.material.userData.uAmp],
            });
        }

        this.onReady();
    }

    /* Вписуємо сцену в полотно будь-якої форми.
       Аркуш посеред перегортання стоїть ребром до камери й вільним краєм
       виходить уперед майже на всю свою ширину — тому в кадр закладаємо
       запас саме на цю, найближчу до камери, точку, інакше кути аркуша
       зрізає край полотна. */
    fit(w, h) {
        if (!w || !h) return;
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;

        const k = 2 * Math.tan((this.camera.fov * Math.PI) / 360);
        const zNear = W;                       // наскільки аркуш виходить на камеру
        const byHeight = zNear + (H * 1.06) / k;
        const byWidth = (W * 2 * 1.08) / (k * this.camera.aspect);
        const z = Math.max(byHeight, byWidth);

        this.camera.position.z = z;
        this.camera.near = Math.max(0.5, z - zNear - 1);
        this.camera.far = z + T + 2;
        this.camera.updateProjectionMatrix();
    }

    /** scrub: 0..1 — ручне гортання; null — автоматичне */
    setScrub(v) { this.scrub = v; }

    update(dt) {
        const leaves = this.leaves;
        if (!leaves.length) return;

        if (this.scrub === null) {
            this.time += dt;
            for (let i = 0; i < leaves.length; i++) {
                const p = ((this.time / CYCLE) + i / leaves.length) % 1;
                /* Аркуш плавно перелітає, а потім лежить на лівому стосі —
                   там він не відрізняється від верхньої сторінки, тож
                   стрибок на початок циклу непомітний. */
                const u = Math.min(1, p / FLIGHT);
                leaves[i].a = Math.PI * u * u * (3 - 2 * u);
            }
        } else {
            /* під курсором веде один аркуш, решта лягає у найближчий стос */
            const target = this.scrub * Math.PI;
            leaves[0].a += (target - leaves[0].a) * Math.min(1, dt * 14);
            for (let i = 1; i < leaves.length; i++) {
                const rest = Math.round(leaves[i].a / Math.PI) * Math.PI;
                leaves[i].a += (rest - leaves[i].a) * Math.min(1, dt * 6);
            }
        }

        for (const L of leaves) {
            L.pivot.rotation.y = -L.a;
            const amp = Math.sin(L.a) * 0.34;
            L.amp[0].value = amp;
            L.amp[1].value = -amp;
        }

        this.renderer.render(this.scene, this.camera);
    }
}
