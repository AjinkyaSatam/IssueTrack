# IssueTrack commercial

A 32-second landscape product advertisement rendered at 1920 x 1080, 24 fps, with H.264 video and 48 kHz AAC stereo sound. The design uses IssueTrack's existing purple/navy visual identity.

## Files

- IssueTrack-Commercial-1080p.mp4 — finished video with narration, original instrumental music, and optional English subtitles.
- IssueTrack-Commercial-Poster.jpg — shareable title-card image.
- IssueTrack-Commercial.srt — optional narration captions.
- storyboard.jpg — six-scene overview.
- render_ad.py — editable animation, audio composition and rendering source.
- narration/ — six locally synthesized English narration clips.

## Story

| Time | Scene |
| --- | --- |
| 0–4 seconds | Too many tasks. Too little clarity. |
| 4–7.5 | Meet IssueTrack. One workspace. Clear next steps. |
| 7.5–14 | Real dashboard screenshot with a slow pan. |
| 14–21.5 | Illustrative Kanban animation from to do to done. |
| 21.5–27 | Comments, ownership, and workspace roles. |
| 27–32 | Make progress visible. Plan. Track. Move forward. |

The dashboard image comes from the working local application. The animated board and team diagram illustrate existing features. The video makes no claim that report exports or GitHub synchronization are implemented. No deployment URL is shown because the application has not been published.

## Audio and production

Narration is synthesized locally with Microsoft Zira. Music is an original deterministic instrumental composition generated in the Python source; no stock music was used. Font: Windows Segoe UI. The project checkmark logo is redrawn as vector-style shapes.

To render on Windows, install Pillow and NumPy in your Python environment, then install imageio-ffmpeg into this folder's .deps directory. Keep the six narration WAV files and the project's artifacts/qa/dashboard-desktop.png screenshot available, then run render_ad.py. Pass --preview-only to build the storyboard and soundtrack without encoding the video.

Final audio is normalized to a target of -16 LUFS with a -2 dBTP processing ceiling. The MP4 uses fast-start metadata for web playback.
