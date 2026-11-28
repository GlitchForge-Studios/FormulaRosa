import { DatabaseSync } from 'node:sqlite';
import { createTable } from './QueryBuilder.ts';
import { executeRun } from './Execute.ts';

const db = new DatabaseSync('./data/f2_results.db');

db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA journal_mode = WAL');

export default db;

export function databaseInitialize(): void {

    // Volgorde is belangrijk: een tabel met een foreign key moet na de tabel komen waar hij naar verwijst.
    const tables: Query[] = [
        createTable('sessions', [
            { name: 'session_uuid', dataType: 'VARCHAR', primaryKey: true },
            { name: 'track_name', dataType: 'VARCHAR', nullable: false },
            { name: 'track_id', dataType: 'INTEGER', nullable: false },
            { name: 'session_type', dataType: 'VARCHAR', nullable: false },
            { name: 'created_at', dataType: 'DATETIME', nullable: false, defaultValue: 'CURRENT_TIMESTAMP' },
        ]),

        createTable('race_results', [
            { name: 'id', dataType: 'INTEGER', primaryKey: true },
            {
                name: 'session_uuid', dataType: 'VARCHAR', nullable: false,
                references: { table: 'sessions', column: 'session_uuid', onDelete: 'CASCADE' }
            },
            { name: 'position', dataType: 'INTEGER', nullable: false },
            { name: 'race_number', dataType: 'INTEGER', nullable: false },
            { name: 'driver_name', dataType: 'VARCHAR', nullable: false },
            { name: 'num_of_laps', dataType: 'INTEGER', nullable: false },
            { name: 'total_race_time', dataType: 'TEXT', nullable: false },
            { name: 'best_lap_time', dataType: 'TEXT', nullable: false },
            { name: 'points', dataType: 'INTEGER', nullable: false },
            { name: 'status', dataType: 'TEXT', nullable: false },
            { name: 'team_name', dataType: 'VARCHAR', nullable: false },
        ]),

        createTable('race_result_tyre_stints', [
            { name: 'id', dataType: 'INTEGER', primaryKey: true },
            {
                name: 'race_result_id', dataType: 'INTEGER', nullable: false,
                references: { table: 'race_results', column: 'id', onDelete: 'CASCADE' }
            },
            { name: 'stint_number', dataType: 'INTEGER', nullable: false },
            { name: 'compound', dataType: 'VARCHAR', nullable: false },
            { name: 'start_lap', dataType: 'INTEGER', nullable: false },
            { name: 'end_lap', dataType: 'INTEGER', nullable: false },
        ]),

        createTable('penalties', [
            { name: 'id', dataType: 'INTEGER', primaryKey: true },
            { name: 'race_number', dataType: 'INTEGER', nullable: false },
            { name: 'driver_name', dataType: 'VARCHAR', nullable: false },
            { name: 'seconds', dataType: 'INTEGER', nullable: false },
            {
                name: 'origin_session_uuid', dataType: 'VARCHAR', nullable: false,
                references: { table: 'sessions', column: 'session_uuid', onDelete: 'CASCADE' }
            },
            {
                name: 'applied_session_uuid', dataType: 'VARCHAR', nullable: true,
                references: { table: 'sessions', column: 'session_uuid', onDelete: 'SET NULL' }
            },
            { name: 'created_at', dataType: 'DATETIME', nullable: false, defaultValue: 'CURRENT_TIMESTAMP' },
            { name: 'applied_at', dataType: 'DATETIME', nullable: true },
        ]),
    ];

    for (const table of tables) {
        executeRun(table);
    }
}
