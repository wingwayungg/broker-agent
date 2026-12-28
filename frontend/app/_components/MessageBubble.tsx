import { memo } from "react";
import type { TextItem } from "@/app/_lib/items";
import { renderMarkdown } from "@/app/_lib/markdown";
import { LivePositions } from "./LivePositions";

const CLASSES = { user: "msg user", assistant: "msg assistant", status: "msg system pending", error: "msg error" };

// Memoized so a streaming reply re-renders only its own bubble's markdown.
export const MessageBubble = memo(function MessageBubble({ item, showLive }: { item: TextItem; showLive: boolean }) {
    if (item.kind === "assistant") {
        return (
            <div className={CLASSES.assistant}>
                {renderMarkdown(item.text)}
                {showLive && <LivePositions />}
            </div>
        );
    }
    return <div className={CLASSES[item.kind]}>{item.text}</div>;
});
