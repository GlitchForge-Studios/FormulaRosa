import { select, where, orderBy } from './database/QueryBuilder.ts';
import { execute, executeFirst } from './database/Execute.ts';

const lastRace = executeFirst<{ session_uid: string; track_name: string; session_type: string }>(
    orderBy(select('races', ['session_uid', 'track_name', 'session_type', 'created_at']), ['created_at'], 'DESC')
);

console.log('Laatste race:', lastRace);

if (lastRace) {
    const results = execute(
        orderBy(
            where(select('race_results', ['position', 'driver_name', 'team_name', 'points']), 'session_uid', lastRace.session_uid),
            ['position']
        )
    );

    console.table(results);
}
