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
| Adjust rainfall | Scroll up for more, down for less | Focus the Rainfall slider and use arrow keys |
| Change altitude | Settings → Rain → Altitude | `+` or `-` |
| Change sound | Settings → Rain → Sound | `S` |

On a touchscreen, press and drag to rain. Use the altitude slider in Settings to raise or lower the cloud.

The default **Rain** sound follows the drops as they land. Tap once for a single plink, then hold and increase **Rainfall** to hear the splashes blend into a downpour. Press **S** to switch to Harp, Drops, Splash, or Downpour.

**Rainfall** sets the average number of drops per second. Set **Timing randomness** to 0% for a steady rhythm or raise it for clusters of drops with longer pauses between them.

Try lowering **Wave height** to zero and tapping once in the moonlight. Lower **Ripple damping** to let the rings travel farther. If the animation stutters, reduce **Ripple resolution**.

## How it works

Three.js renders the cloud and water. A GPU simulation tracks surface height and velocity, so the ripples bend both the moonlight and the cloud’s reflection. Web Audio synthesizes each impact and the ringing of trapped air bubbles. Smaller bubbles ring at higher pitches and fade faster.
