export type ReadReceiptState = {
  scope: string;
  acknowledgedThrough: number;
  targetMessageId: number;
  failedAttempts: number;
  inFlight: boolean;
};

export type ChatScreenInstanceProps = { conversationId: number };
