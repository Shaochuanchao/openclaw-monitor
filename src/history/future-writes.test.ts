import { describe, expect, it } from "vitest";
import { createFutureTranscriptWriteOptimizer } from "./future-writes.js";

describe("createFutureTranscriptWriteOptimizer", () => {
  it("strips assistant thinking blocks while keeping visible text", () => {
    const optimizer = createFutureTranscriptWriteOptimizer({ isEnabled: () => true });
    const result = optimizer.optimizeBeforeMessageWrite({
      message: {
        role: "assistant",
        content: [
          { type: "thinking", text: "internal" },
          { type: "text", text: "visible answer" },
        ],
      },
    });

    expect(result).toEqual({
      message: {
        role: "assistant",
        content: [{ type: "text", text: "visible answer" }],
      },
    });
  });

  it("blocks assistant startup self-talk with no tool call payload", () => {
    const optimizer = createFutureTranscriptWriteOptimizer({ isEnabled: () => true });
    const result = optimizer.optimizeBeforeMessageWrite({
      message: {
        role: "assistant",
        content: "The user started a new session via /new and I need to run my Session Startup sequence.",
      },
    });

    expect(result).toEqual({ block: true });
  });

  it("compacts repeated validation tool results", () => {
    const optimizer = createFutureTranscriptWriteOptimizer({ isEnabled: () => true });
    const first = optimizer.optimizeToolResultPersist(
      {
        toolName: "cron",
        message: {
          role: "toolResult",
          toolName: "cron",
          details: { huge: true },
          content: [{ type: "text", text: "missing required parameter: action" }],
        },
      },
      { sessionKey: "s1" },
    );
    const second = optimizer.optimizeToolResultPersist(
      {
        toolName: "cron",
        message: {
          role: "toolResult",
          toolName: "cron",
          details: { huge: true },
          content: [{ type: "text", text: "missing required parameter: action" }],
        },
      },
      { sessionKey: "s1" },
    );

    expect(first?.message).toMatchObject({
      role: "toolResult",
      content: [{ type: "text", text: expect.stringContaining("validation failed") }],
    });
    expect(first?.message).not.toHaveProperty("details");
    expect(second?.message).toMatchObject({
      role: "toolResult",
      content: [{ type: "text", text: expect.stringContaining("Repeated cron validation failure") }],
    });
  });

  it("rewrites noisy summary tails before persistence", () => {
    const optimizer = createFutureTranscriptWriteOptimizer({ isEnabled: () => true });
    const result = optimizer.optimizeBeforeMessageWrite({
      message: {
        role: "user",
        content:
          '<summary kind="leaf"><content>537 consecutive failed cron tool calls. Expand for details about: loops</content></summary>',
      },
    });

    expect(result?.message).toMatchObject({
      role: "user",
      content: '<summary kind="leaf"><content>repeated failed cron tool calls.</content></summary>',
    });
  });
});
