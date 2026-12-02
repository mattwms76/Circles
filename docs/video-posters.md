# Video compression and posters

## Client compression

`hooks/create/use-create-media.ts` calls `compressedVideoBase64` (`lib/video-compression*.ts`) before any MP4 upload:

- **Native development and release builds** use `react-native-compressor` (with `react-native-nitro-modules`) to re-encode to H.264 MP4 with the longest edge at most 1280 px (about 720p) and about 2 Mbps (`lib/video-upload-policy.ts`). Source metadata such as location is not copied (`preserveMetadata: false`).
- The encode is used only when it is smaller than the original and within the current upload limit (`shouldUseCompressedVideo`). Recorder submissions are checked again with the same `inspectRecordedMp4` rules the server applies.
- **Web, Expo Go and any encoder failure** upload the original file unchanged. The native module is loaded lazily, so a build without it behaves like Expo Go.

The server limit stays 20 MB and the server still validates every MP4; compression is an optimisation, not a trust boundary.

## Posters

After the video upload, the composer grabs one frame about 0.5 s in (`lib/video-poster*.ts`: `expo-video-thumbnails` on native, a canvas frame grab on web) and uploads it with `social.upload({ purpose: "videoPoster" })`. The server runs the normal raster validation, then re-encodes it to a JPEG within 1280 px and 1 MB (`validateVideoPosterUpload`). `createPost` accepts `mediaPoster` only for video posts, only as the caller's own unclaimed managed image upload of at most 1 MB, and never equal to the video URL. Poster failure never blocks publishing: the post goes out without one, and the result is cached with the video upload so a retry sends the same payload.

A poster is stored as an ordinary encrypted managed upload and linked in `circles_app."postVideoPosters"` (`postId`, `poster`). It has no access rule of its own: `GET /api/media/` authorizes it through the post that uses it (circle privacy, membership, takedowns), exactly like the video. Deleting the post releases the poster through the same deletion queue.

## Feed playback

`components/post-video.tsx` renders the poster (or a plain porcelain card for older videos) with a coral play button. The video player and its `/api/media/` request are created only after the member presses play.

## Migration 0056 (prepared, not applied)

`operations/migrations/0056_circles_post_video_posters.sql` creates the table with forced RLS, the runtime policy and the restrictive anon/authenticated deny policy, and is owner-gated like 0054/0055. Code deployed before it is applied probes for the table, publishes video posts without posters and leaves poster uploads unclaimed so normal reclamation removes them. After the owner applies 0056, posters start appearing within a minute without a restart.

## Build note

`react-native-compressor`, `react-native-nitro-modules` and `expo-video-thumbnails` are native modules: a new development or release build is needed before compression and native posters run on devices. This repository's tests cover the policy, server validation and database behaviour, not on-device encoding.
