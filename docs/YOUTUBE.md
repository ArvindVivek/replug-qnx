# YouTube: Replug demo video

## Upload sheet

**Title** (under 100 characters)

Replug: AI-planned EV charging retries under a QNX 8.0 deadline

**Description**

Replug is car-side software for EV fast charging that I built on QNX 8.0. When a charging session fails to start at a working charger, the car asks an AI planner for better settings for the next try, while a QNX timer gives it 8 seconds at most and fixed safety checks written in C decide whether its plan is allowed to run at all. If the AI is late, wrong or offline, the car falls back to the ChargeX Seamless Retry table, so the AI can never make a retry less safe.

Six of the eleven scenes are cut from one continuous screen recording made on QNX 8.0, running as an x86_64 guest in a QEMU/KVM virtual machine (inside WSL2 on Windows 11), so no car hardware was involved and the charger is a message-level simulation. A script typed the commands. The first plan in the recording comes from a live model call; the late plan is a recorded answer replayed on purpose, held past the deadline. The other five scenes are graphics drawn from the measured results, and the 10 of 10 result comes from a single live test run, which the video says on screen.

0:00 The problem
0:12 Live on QNX
0:28 A live retry
0:47 The design
1:01 The deadline
1:25 The fallback
1:39 Safety
1:57 The security policy
2:11 The result
2:28 Measured on QNX
2:41 Open source

The code, the test cases and every measured number are in the public repo: https://github.com/ArvindVivek/replug-qnx

Built for the QNX Global Hackathon.

**Tags**

QNX, QNX 8.0, QNX Neutrino, RTOS, EV charging, electric vehicles, ISO 15118, automotive software, embedded C, real-time, Claude, AI safety, QEMU, hackathon

**Visibility:** Public (Devpost rejects unlisted and private videos)

**Category:** Science & Technology

**Made for kids:** No

**Thumbnail:** `media/thumbnail.png` (1280x720, 16:9)

**File:** `video/out/replug-demo-nosubs.mp4` (voice, no burned captions), plus `video/out/replug-demo.srt`
added as the YouTube caption track. The same build also writes `video/out/replug-demo.mp4` (voice and burned
captions), which is the one to measure for length.

## Owner steps

All commands run on the Mac from the repo root. Full details are in `video/README.md`, "Record and rebuild on
the Mac".

1. **Record the voice.** Read `docs/voiceover-script.md`, section "The script", from the first paragraph to the last
   in one take (11 paragraphs, one per scene). Pause about 2 seconds between paragraphs and keep pauses inside a
   paragraph under a second; leave about a second of silence at the start and the end. If a sentence goes wrong,
   pause 2 seconds and read the whole paragraph again, then cut the bad take out before building. Save the file
   as `video/voiceover.mp3` (if you record in Voice Memos, drag it to Downloads first, then copy it into `video/`).

2. **Build the video with the voice.**

   ```
   npm --prefix video install
   npm --prefix video run voice       # checks the paragraph split and prints the scene table, no render
   npm --prefix video run render      # voice step, then render; about 2 minutes
   ```

   Output: `video/out/replug-demo-nosubs.mp4` (voice, no captions), `video/out/replug-demo.mp4` (voice and
   burned captions) and `video/out/replug-demo.srt`. If the voice step stops because it found the wrong number
   of paragraphs, it prints the gaps and a suggested command. Run `npm --prefix video run voice -- --min-silence 1.4`
   until it passes, then add `"voice": { "minSilence": 1.4 }` to `video/kit.config.json`, because render runs the voice
   step again without the flag, and render again (see "Fix a mis-split" in `video/README.md`).

   **The film is tight.** With the placeholder voice it runs 2:57.6, less than a second under the 2:58 limit, so
   `npm run voice` fails if your voice is even a little slower. It first speeds the voice up by at most 10 percent
   (pitch kept) and tells you when it did. If it still fails, it says by how many seconds, and the fix is to trim
   your recording: shorten the pauses inside paragraphs (keep them under a second), trim the silence at the start and
   end, and read at a steady pace, then record again. Do not edit scene times in `video/src/data.ts`; the voice step
   writes them.

3. **Check the length is under 3:00.**

   ```
   ffprobe -v error -show_entries format=duration -of csv=p=0 video/out/replug-demo.mp4
   ```

   It prints seconds; anything under 180 is fine (with the placeholder voice the film is 177.6).

4. **Set the chapter times.** The chapter list in the description above uses the planned scene starts from
   `video/src/data.ts`. The scene table that `npm run voice` printed has the real start of each scene with your
   voice: replace each chapter time with it (the first stays 0:00, they must ascend, and each must be at least
   10 seconds after the one before).

5. **Upload.** Upload `video/out/replug-demo-nosubs.mp4` to YouTube with the title, description, tags and
   thumbnail above, add `video/out/replug-demo.srt` as the captions, set it to **Public**, and paste the URL into "Demo video URL" in `docs/SUBMISSION.md` and on Devpost.
   Commit `video/voiceover.mp3` and `video/src/voice-timing.json` so the repo rebuilds the same video.
