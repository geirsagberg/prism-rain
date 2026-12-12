# Prism

Guide a cloud over moonlit water. Each drop sends ripples through the reflection, lights up a splash of color, and plucks a harp string.

![A small cloud raining onto a rainbow of ripples beside the moon’s reflection](prism.webp)

## Run locally

With Node.js 22.12 or later and npm installed, run

```sh
npm ci
npm run build
```

Open `Prism.html` in a browser with WebGL 2 support. The file works offline. Rebuild it after editing the source. Run `npm run check` to type-check and lint.

## Play

| Action | Mouse | Keyboard |
| --- | --- | --- |
| Move the cloud | Move the pointer | Arrow keys |
| Make it rain | Hold the left button | Hold Space |
| Change altitude | Scroll | `+` or `-` |
| Change sound | Settings → Rain → Sound | `S` |

On a touchscreen, press and drag to rain. Use the altitude slider in Settings to raise or lower the cloud.

Try lowering **Wave height** to zero and tapping once in the moonlight. Lower **Ripple damping** to let the rings travel farther. If the animation stutters, reduce **Ripple resolution**.

## How it works

Three.js renders the cloud and water. A GPU simulation tracks surface height and velocity, so the ripples bend both the moonlight and the cloud’s reflection. Web Audio synthesizes four sounds on the fly — Harp, Drops, Splash, and Downpour.
