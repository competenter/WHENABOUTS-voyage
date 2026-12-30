import { useApp } from './appStore';
import { ask } from './Dialog';
import { download, downloadCase } from './download';
import { focusSoon } from './focus';

/** What stands in the way of saving, above everything else until it is settled. */
export function Notices() {
  const warning = useApp((s) => s.warning);
  const backup = useApp((s) => s.backup);
  const stale = useApp((s) => s.stale);
  const network = useApp((s) => s.network);
  const loadNewer = useApp((s) => s.loadNewer);
  const keepMine = useApp((s) => s.keepMine);
  const after = () => focusSoon('#timeline', '#new-event');

  return (
    <div className="notices">
      {(warning || backup !== null) && (
        <div className="notice error">
          {warning && (
            <p className="grow" role="alert">
              {warning}
            </p>
          )}
          {backup !== null && (
            <button type="button" onClick={() => download('whenabouts-unreadable.json', backup)}>
              Download the unreadable data
            </button>
          )}
        </div>
      )}
      {stale && (
        <div className="notice" role="alert" aria-label="Changed in another tab">
          <p className="grow">
            <strong>This case was changed in another tab.</strong> Nothing you change here is saved until you choose which
            version to keep.
          </p>
          <p className="row">
            <button
              type="button"
              className="primary"
              onClick={() => {
                loadNewer();
                after();
              }}
            >
              Load the newer version
            </button>
            <button type="button" onClick={() => downloadCase(network)}>
              Save this tab’s version to a file
            </button>
            <button
              type="button"
              onClick={() =>
                ask({
                  title: 'Keep this tab’s version?',
                  text: 'It takes the place of what the other tab saved.',
                  yes: 'Overwrite the other tab’s changes',
                  onYes: () => {
                    keepMine();
                    after();
                  },
                })
              }
            >
              Keep this tab’s version
            </button>
          </p>
        </div>
      )}
    </div>
  );
}
