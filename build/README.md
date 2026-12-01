# Build Resources

## Icons

Generated from the mascot artwork (`Examples/VPNPersonalTunnel.png`) by:

```
python3 build/make-icons.py
```

(requires Pillow: `pip install pillow`)

The full scene is only legible at large sizes, so sizes of 128px and up use the
whole picture and smaller sizes use just the shield + padlock from its center.

| File | Used for |
| --- | --- |
| `icon.ico` | Windows exe, installer and taskbar (`build.win.icon`) — one image per size |
| `icons/NxN.png` | Linux AppImage / deb (`build.linux.icon`) |
| `icon.png` | 1024px full scene, fallback for other targets |
| `../src/renderer/assets/app-mark.png` | Header badge in the app |

Re-run the script after changing the artwork. If the new artwork's layout
differs, adjust `SHIELD_BOX` in the script to the region around the shield.
