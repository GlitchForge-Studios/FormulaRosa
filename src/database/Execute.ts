import db from './Database.ts';

export function execute<T = unknown>(query: Query): T[] {
    const statement = db.prepare(query.query);

    return statement.all(...query.params) as T[];
}

export function executeFirst<T = unknown>(query: Query): T | undefined {
    const statement = db.prepare(query.query);

    return statement.get(...query.params) as T | undefined;
}

export function executeRun(query: Query) {
    const statement = db.prepare(query.query);

    return statement.run(...query.params);
}