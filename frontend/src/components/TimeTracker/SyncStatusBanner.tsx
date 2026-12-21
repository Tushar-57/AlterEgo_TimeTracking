import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { motion } from 'framer-motion';
import { Button } from '../ui';
import { useToast } from '../../hooks/use-toast';
import { useAuth } from '../../context/AuthContext';
import { fetchWithToken } from '../../utils/auth';

type AgenticSyncStatus = {
 enabled: boolean;
 configured: boolean;
 pending: number;
 retry: number;
 processing: number;
 failed: number;
 success: number;
 cooldownRemainingSeconds: number;
 nextAttemptAt?: string | null;
 degraded: boolean;
 hasFailures?: boolean;
 /** Why entries are waiting, when they are held back by the alter ego being unavailable. */
 waitingReason?: string | null;
 /** A few of the most recent failures, with the reason each gave. */
 recentFailures?: Array<{
 eventType: string;
 reason: string;
 lastAttemptAt?: string | null;
 attempts: number;
 }>;
};

type ApiEnvelope<T> = {
 success: boolean;
 message?: string;
 data?: T;
 errors?: Record<string, string> | null;
};

/**
 * Says when tracked time has not reached the alter ego yet, and offers to
 * try again or give up on what will never go through. Moved out of the
 * Timer page as it was; nothing here changed.
 */
export const SyncStatusBanner = () => {
 const { isAuthenticated } = useAuth();
 const { toast } = useToast();
 const [agenticSyncStatus, setAgenticSyncStatus] = useState<AgenticSyncStatus | null>(null);
 const [agenticRetryInProgress, setAgenticRetryInProgress] = useState(false);
 const [agenticConfirmDiscard, setAgenticConfirmDiscard] = useState(false);

 useEffect(() => {
 if (!isAuthenticated) {
 setAgenticSyncStatus(null);
 return;
 }

 let isActive = true;

 const fetchAgenticSyncStatus = async () => {
 try {
 const envelope = await fetchWithToken<ApiEnvelope<AgenticSyncStatus>>('/api/agentic/sync/status');
 if (!isActive || !envelope?.success || !envelope?.data) {
 return;
 }

 setAgenticSyncStatus(envelope.data);
 } catch {
 // Non-blocking status panel only.
 }
 };

 void fetchAgenticSyncStatus();
 const timer = window.setInterval(() => {
 void fetchAgenticSyncStatus();
 }, 45000);

 return () => {
 isActive = false;
 window.clearInterval(timer);
 };
 }, [isAuthenticated]);

 /**
  * Try the stuck entries again, and say what actually happened.
  *
  * This used to queue them, say "queued for retry", and stop — so the same
  * count sat there afterwards and pressing the button appeared to do nothing.
  * It also could not have worked: the other half runs on an instance that
  * sleeps, and a retry sent to a sleeping server times out exactly as the
  * first attempt did. That is fixed on the server, which now wakes it first;
  * this waits for the result and reports the real numbers.
  */
 const retryFailedAgenticEvents = async () => {
 if (agenticRetryInProgress) {
 return;
 }

 const before = agenticSyncStatus?.failed || 0;
 setAgenticRetryInProgress(true);
 try {
 await fetchWithToken<ApiEnvelope<{ retried: number }>>('/api/agentic/sync/retry-failed?limit=1000', {
 method: 'POST',
 });
 await fetchWithToken<ApiEnvelope<{ triggered: boolean }>>('/api/agentic/sync/process-now', {
 method: 'POST',
 });

 // Waking a sleeping instance and draining the queue takes longer than one
 // request, so watch until it settles rather than reporting immediately on
 // a number that has not moved yet.
 let latest: AgenticSyncStatus | null = agenticSyncStatus;
 for (let attempt = 0; attempt < 20; attempt += 1) {
 await new Promise(resolve => setTimeout(resolve, 3000));
 const status = await fetchWithToken<ApiEnvelope<AgenticSyncStatus>>('/api/agentic/sync/status');
 if (status.success && status.data) {
 latest = status.data;
 setAgenticSyncStatus(status.data);
 const busy = (status.data.pending || 0) + (status.data.retry || 0) + (status.data.processing || 0);
 if (busy === 0) break;
 // Requeued, but held back by an outage: no point watching it for a minute.
 if ((status.data.failed || 0) === 0 && (status.data.cooldownRemainingSeconds || 0) > 0) break;
 }
 }

 const remaining = latest?.failed || 0;
 const recovered = Math.max(0, before - remaining);
 const stillWaiting = (latest?.pending || 0) + (latest?.retry || 0) + (latest?.processing || 0);

 if (remaining === 0 && stillWaiting > 0) {
 // Nothing failed, but the alter ego is not taking them yet: say so
 // rather than "All caught up" over a queue that has not moved.
 toast({
 title: 'Queued',
 description: latest?.waitingReason
 || `${stillWaiting} ${stillWaiting === 1 ? 'entry is' : 'entries are'} waiting and will go through on their own.`,
 className: 'bg-muted text-foreground border-border',
 });
 } else if (remaining === 0) {
 toast({
 title: 'All caught up',
 description: before > 0
 ? `${before} ${before === 1 ? 'entry' : 'entries'} went through.`
 : 'Everything has reached your alter ego.',
 className: 'bg-muted text-foreground border-border',
 });
 } else {
 toast({
 title: recovered > 0 ? 'Some went through' : 'Still stuck',
 description: recovered > 0
 ? `${recovered} of ${before} went through. ${remaining} still ${remaining === 1 ? 'needs' : 'need'} another try.`
 : `${remaining} still ${remaining === 1 ? 'has not' : 'have not'} gone through. ${latest?.recentFailures?.[0]?.reason || 'No reason was recorded.'}`,
 variant: 'destructive',
 className: 'bg-muted text-foreground border-border',
 });
 }
 } catch (error) {
 const message = error instanceof Error ? error.message : 'Could not reach the server.';
 toast({
 title: 'Could not try again',
 description: `${message} Your tracked time is safe — nothing was lost.`,
 variant: 'destructive',
 className: 'bg-muted text-foreground border-border',
 });
 } finally {
 setAgenticRetryInProgress(false);
 }
 };

 /**
  * Stop trying entries that will never go through.
  *
  * Without this the count can only ever go up: an entry that fails for a
  * reason retrying cannot fix stays failed for ever, and the screen keeps
  * asking about it. Deliberately two steps, because it does give up on
  * something.
  */
 const discardStuckAgenticEvents = async () => {
 setAgenticRetryInProgress(true);
 try {
 const result = await fetchWithToken<ApiEnvelope<{ discarded: number }>>('/api/agentic/sync/discard-stale', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ olderThanHours: 1 }),
 });
 const status = await fetchWithToken<ApiEnvelope<AgenticSyncStatus>>('/api/agentic/sync/status');
 if (status.success && status.data) {
 setAgenticSyncStatus(status.data);
 }
 const discarded = result?.data?.discarded ?? 0;
 setAgenticConfirmDiscard(false);
 toast({
 title: discarded > 0 ? 'Stopped trying those' : 'Nothing to stop',
 description: discarded > 0
 ? `${discarded} ${discarded === 1 ? 'entry' : 'entries'} will not be sent again. Your tracked time is unchanged.`
 : 'There was nothing old enough to give up on.',
 className: 'bg-muted text-foreground border-border',
 });
 } catch (error) {
 const message = error instanceof Error ? error.message : 'Could not reach the server.';
 toast({
 title: 'Could not do that',
 description: message,
 variant: 'destructive',
 className: 'bg-muted text-foreground border-border',
 });
 } finally {
 setAgenticRetryInProgress(false);
 }
 };

 const agenticPendingCount = (agenticSyncStatus?.pending || 0) + (agenticSyncStatus?.retry || 0);
 const agenticHasBacklog = agenticPendingCount > 0 || (agenticSyncStatus?.processing || 0) > 0;
 const agenticIsDegraded = Boolean(
 agenticSyncStatus
 && ((agenticSyncStatus.cooldownRemainingSeconds || 0) > 0 || agenticHasBacklog)
 );
 const agenticHasFailedOnly = Boolean(
 agenticSyncStatus
 && (agenticSyncStatus.failed > 0 || agenticSyncStatus.hasFailures)
 );
 // What the person is actually being told about: entries that have stopped
 // trying on their own. A backlog still moving is not something to act on.
 const agenticStuckCount = agenticSyncStatus?.failed || 0;
 const agenticFailureReason = agenticSyncStatus?.recentFailures?.[0]?.reason || null;
 const agenticWaitingReason = agenticSyncStatus?.waitingReason || null;

 if (!(agenticIsDegraded || agenticHasFailedOnly)) return null;

 return (
 
 <motion.div
 className="rounded-2xl border border-amber-300/60 bg-amber-50/85 p-4 text-amber-900 shadow-sm dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-100"
 initial={{ opacity: 0, y: -10 }}
 animate={{ opacity: 1, y: 0 }}
 transition={{ duration: 0.25 }}
 role="status"
 >
 <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
 <div className="flex items-start gap-3">
 <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
 <div className="space-y-1 text-sm">
 <p className="font-semibold">
 {agenticStuckCount > 0
 ? `${agenticStuckCount} ${agenticStuckCount === 1 ? 'entry has' : 'entries have'} not reached your alter ego`
 : 'Catching up on what you have tracked'}
 </p>
 <p>
 {agenticStuckCount > 0
 ? 'Your tracked time is saved and unaffected. This is only the copy used for insights.'
 : 'Everything is saved. It is still working through the backlog.'}
 </p>
 {agenticRetryInProgress && (
 <p className="text-xs opacity-90">Trying now — this can take a minute.</p>
 )}
 {!agenticRetryInProgress && agenticFailureReason && (
 <p className="text-xs opacity-90">Last reason: {agenticFailureReason}</p>
 )}
 {!agenticRetryInProgress && agenticPendingCount > 0 && agenticStuckCount > 0 && agenticWaitingReason && (
 <p className="text-xs opacity-90">
 {agenticPendingCount} more waiting. {agenticWaitingReason}
 </p>
 )}
 {!agenticRetryInProgress && agenticPendingCount > 0 && agenticStuckCount === 0 && (
 <p className="text-xs opacity-90">
 {agenticPendingCount} waiting to go through.
 {agenticWaitingReason ? ` ${agenticWaitingReason}` : ''}
 </p>
 )}
 </div>
 </div>

 {agenticStuckCount > 0 && (
 <div className="flex shrink-0 flex-wrap gap-2">
 <Button
 type="button"
 variant="outline"
 size="sm"
 onClick={() => {
 void retryFailedAgenticEvents();
 }}
 disabled={agenticRetryInProgress}
 className="rounded-xl border-amber-500/40 bg-amber-100/80 text-amber-900 hover:bg-amber-200 dark:border-amber-600/40 dark:bg-amber-900/40 dark:text-amber-100"
 >
 {agenticRetryInProgress ? 'Trying…' : 'Try again'}
 </Button>

 {agenticConfirmDiscard ? (
 <>
 <Button
 type="button"
 variant="outline"
 size="sm"
 onClick={() => {
 void discardStuckAgenticEvents();
 }}
 disabled={agenticRetryInProgress}
 className="rounded-xl border-amber-500/40 bg-amber-100/80 text-amber-900 hover:bg-amber-200 dark:border-amber-600/40 dark:bg-amber-900/40 dark:text-amber-100"
 >
 Yes, stop trying
 </Button>
 <Button
 type="button"
 variant="ghost"
 size="sm"
 onClick={() => setAgenticConfirmDiscard(false)}
 disabled={agenticRetryInProgress}
 className="rounded-xl"
 >
 Keep trying
 </Button>
 </>
 ) : (
 <Button
 type="button"
 variant="ghost"
 size="sm"
 onClick={() => setAgenticConfirmDiscard(true)}
 disabled={agenticRetryInProgress}
 className="rounded-xl"
 >
 Stop trying these
 </Button>
 )}
 </div>
 )}
 </div>
 </motion.div>
 );
};
