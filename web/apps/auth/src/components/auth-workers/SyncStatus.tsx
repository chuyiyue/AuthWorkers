import type {
    EnteReadonlyState,
    EnteReadonlyStatus,
} from "../../services/auth-workers/contract";

const stateLabels: Record<EnteReadonlyState, string> = {
    disconnected: "未连接",
    authenticating: "正在验证会话",
    syncing: "正在同步",
    ready: "同步完成",
    error: "同步失败",
    "session-expired": "会话已过期",
};

export default function SyncStatus({
    status,
    trashedCount,
}: {
    status: EnteReadonlyStatus;
    trashedCount?: number;
}) {
    return (
        <section aria-label={status.sourceLabel} aria-live="polite">
            <p>
                {status.sourceLabel} · {stateLabels[status.state]}
            </p>
            <dl>
                <dt>已同步</dt>
                <dd>{status.syncedCount}</dd>
                <dt>失败</dt>
                <dd>{status.failedCount}</dd>
                <dt>已删除</dt>
                <dd>{status.deletedCount}</dd>
                {trashedCount !== undefined && (
                    <>
                        <dt>回收站</dt>
                        <dd>{trashedCount}</dd>
                    </>
                )}
                <dt>最后同步</dt>
                <dd>
                    {status.lastSyncAt === null ? (
                        "尚未同步"
                    ) : (
                        <time
                            dateTime={new Date(status.lastSyncAt).toISOString()}
                        >
                            {new Date(status.lastSyncAt).toLocaleString()}
                        </time>
                    )}
                </dd>
            </dl>
            {status.errorMessage && <p>{status.errorMessage}</p>}
            <p>Ente 条目仅供查看，无法在此编辑或删除。</p>
            <p>此域名上的 Ente Passkey 登录已停用。</p>
        </section>
    );
}
