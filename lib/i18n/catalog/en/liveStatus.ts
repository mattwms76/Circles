/**
 * Live media status lines. The live session state machine keeps these English
 * strings as its status values (progress detection compares them), so they are
 * translated only where the status is presented (liveMediaStatusPresentation).
 */
export const liveStatus = {
  preparingCamera: "Preparing camera…",
  joiningLiveStream: "Joining live stream…",
  waitingForHostVideo: "Waiting for host video…",
  rejoiningLiveStream: "Rejoining live stream…",
  reconnectingLiveVideo: "Reconnecting live video…",
  connectingLiveVideo: "Connecting live video…",
  disconnectedWhileInactive:
    "Live video was disconnected while the app was not active. Rejoin live video to continue.",
} as const;
