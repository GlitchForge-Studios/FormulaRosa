import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);


export class GitPublisher {

    public async publish(path: string, message: string): Promise<void> {
        try {
            const { stdout } = await run('git', ['status', '--porcelain', '--', path]);

            if (stdout.trim() === '') {
                console.log('[GIT] Geen wijzigingen om te publiceren');
                return;
            }

            await run('git', ['add', '--', path]);
            await run('git', ['commit', '-m', message, '--', path]);
            console.log(`[GIT] Gecommit: ${message}`);
        } catch (err) {
            console.error('[GIT] Commit mislukt:', errorText(err));
            return;
        }

        try {
            await run('git', ['push']);
            console.log('[GIT] Gepusht');
        } catch (err) {
            console.error('[GIT] Push mislukt, gaat mee met de volgende push:', errorText(err));
        }
    }
}

function errorText(err: unknown): string {
    if (err && typeof err === 'object' && 'stderr' in err && typeof err.stderr === 'string' && err.stderr.trim() !== '') {
        return err.stderr.trim();
    }

    return String(err);
}
