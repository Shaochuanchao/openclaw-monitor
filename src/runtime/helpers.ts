export function stableKey(parts: Array<string | undefined>) {
  return parts
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join("::");
}

type ConversationAliasResolver = (conversationId: string, channel: string) => string[];

const channelAliasResolvers: Record<string, ConversationAliasResolver> = {
  default(conversationId, channel) {
    const prefix = `${channel}:`;
    if (conversationId.startsWith(prefix)) {
      return [conversationId, conversationId.slice(prefix.length)];
    }
    if (!conversationId.includes(":")) {
      return [conversationId, `${prefix}${conversationId}`];
    }
    return [conversationId];
  },
};

export function expandConversationAliases(params: {
  channel?: string;
  conversationId?: string;
}) {
  const conversationId = params.conversationId?.trim();
  if (!conversationId) {
    return [];
  }
  const aliases = new Set<string>([conversationId]);
  const channel = params.channel?.trim();
  const resolver = channel ? channelAliasResolvers[channel] ?? channelAliasResolvers.default : null;
  if (resolver && channel) {
    for (const alias of resolver(conversationId, channel)) {
      const trimmed = alias.trim();
      if (trimmed) {
        aliases.add(trimmed);
      }
    }
  }
  return [...aliases];
}

export function trimText(value: string | undefined, enabled: boolean) {
  if (!enabled || !value) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}
