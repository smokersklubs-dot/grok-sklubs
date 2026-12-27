# Durable completion receipts for native Workflow routines

## Scope and guarantees

The native terminal state and its automation event + intended target receipts are inserted in **the same SQLite transaction**. This applies to native Workflow routines (including deterministic local graphs) newly finishing with the upgraded code, not historic runs. It is not a second workflow engine. Existing scheduler, chain, notice, flow, script and webhook actions are used.

Each row in `routine_terminal_dispatches` is uniquely identified by (source native run, action kind, target ID). A pending row can be claimed once. A source must still be the same terminal native run of the same owner. The action's saved configuration fingerprint is checked again; changed, disabled or deleted targets do not receive old events. The observer `routine.run_ok`/`routine.run_failed` event is tagged so the generic automation listener does not execute its actions a second time. Event-trigger actions use a stable key when handing a webhook to its existing signed delivery queue.

State labels describe **delivery to the existing action API**, not the action's eventual business success:

- `pending`: terminal receipt committed; action not yet claimed. Recoverable at startup/tick.
- `claimed`: a local process reserved it. If that process stops before closing it, the next startup marks it `uncertain`. The process may already have admitted or performed the action; do not blindly repeat it.
- `admitted`: handed to the native scheduler/trigger or internal observer. A held child remains in the existing native pending queue; inspect its run receipt for actual outcome.
- `cancelled`: source/configuration no longer matches, the action is disabled, or native admission refused it.
- `failed` / `uncertain`: do not automatically replay. Check the target and its own execution evidence.

The workflow completion transaction no longer has a commit-before-dispatch loss window. The separate claim-before-action window deliberately favors **no duplicate external effects** over replay without evidence. The legacy native pending queue's dequeue/admission boundary and the existing signed webhook's delivery/retry protocol are not replaced. This is not a guarantee of remote exactly-once side effects, arbitrary process crashes at all downstream boundaries, or distributed multi-replica orchestration. The observer notification itself is not a durable external message; its actionable consumers are captured individually. The existing loop-guard context for already queued trigger-started routines is a separate legacy concern.

## Deployment and rollback

Both new tables and their index are created with additive, idempotent CREATE TABLE/INDEX IF NOT EXISTS in routine-terminal-outbox.ts, following the existing module-owned schema convention. There is no destructive data migration, no new provider, no replay of historic terminal runs. The tables reference the existing owner/routine/native run and are removed with deleted owner/routine records. Native history pruning protects pending and claimed receipts.

Before rollout, back up the SQLite file using the established procedure. Run the server as the existing **single SQLite process**; a multi-replica deployment needs a worker lease rather than startup recovery sweeping another active process's claims. Verify the preproduction scheduler and these process-restart cases before enabling production.

Rollback to the previous server version is schema-compatible but will not process pending durable targets; do not roll back while pending/claimed work exists unless its operator explicitly parks it. Preserve all receipts and inspect uncertain actions with their destination before any manual retry. Do not copy pending rows into an old trigger engine or delete the tables to reissue them. A forward patch restores processing of pending (unclaimed) rows and leaves terminal/uncertain rows untouched. No provision to retry a claimed or completed row automatically is included.

## Reproducible verification

From server/ with the repository's locked dependencies:

```sh
node --import tsx --test test/workflow-terminal-outbox.test.ts test/workflow-routine-wait.test.ts
npm run typecheck
```

Fixture 1 terminates the real process with exit 77 in an early native-run listener **after the transaction commits but before the automation listener executes**. A new process recovers one observer event, one child notice, one configured trigger notice; a further restart does not duplicate them. Fixture 2 terminates with exit 78 immediately after the child dispatch has been atomically claimed; the next process marks that target uncertain, does not execute it, and admits the other pending target once. Other tests change or disable targets and alter the source status between processes, requiring cancellation. No real external service, credentials or purchases are involved.
