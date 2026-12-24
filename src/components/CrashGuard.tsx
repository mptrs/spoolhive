import { Component, type ComponentChildren } from 'preact';

/** Without this a mistake on one screen leaves the whole app blank, with no way out on a phone. */
export class CrashGuard extends Component<{ children: ComponentChildren }, { failed: boolean }> {
  state = { failed: false };

  componentDidCatch(error: unknown): void {
    console.error(error);
    this.setState({ failed: true });
  }

  render(): ComponentChildren {
    if (!this.state.failed) return this.props.children;
    return (
      <div class="screen">
        <div class="screen__body">
          <div class="empty">
            Something went wrong on this screen. Your inventory is safe.
            <button
              type="button"
              class="btn btn--block"
              style={{ marginTop: '16px' }}
              onClick={() => {
                location.hash = '/';
                location.reload();
              }}
            >
              Start again
            </button>
          </div>
        </div>
      </div>
    );
  }
}
