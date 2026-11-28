import type { SQLInputValue } from 'node:sqlite';

type Operator = '=' | '!=' | '<>' | '>' | '<' | '>=' | '<=' | 'LIKE';

type JoinType = 'INNER' | 'LEFT' | 'RIGHT';

export function select(
    table: string,
    columns: string[] = ['*'],
    distinct: boolean = false
): Query {
    return {
        query: `SELECT ${distinct ? 'DISTINCT ' : ''}${columns.join(', ')} FROM ${table}`,
        params: []
    };
}

export function join(
    query: Query,
    table: string,
    condition: string,
    type: JoinType = 'INNER'
): Query {
    return {
        query: `${query.query} ${type} JOIN ${table} ON ${condition}`,
        params: query.params
    };
}

export function where(
    query: Query,
    column: string,
    value: SQLInputValue,
    operator: Operator = '='
): Query {
    return {
        query: `${query.query} WHERE ${column} ${operator} ?`,
        params: [...query.params, value]
    };
}

export function and(
    query: Query,
    column: string,
    value: SQLInputValue,
    operator: Operator = '='
): Query {
    return {
        query: `${query.query} AND ${column} ${operator} ?`,
        params: [...query.params, value]
    };
}

export function or(
    query: Query,
    column: string,
    value: SQLInputValue,
    operator: Operator = '='
): Query {
    return {
        query: `${query.query} OR ${column} ${operator} ?`,
        params: [...query.params, value]
    };
}

export function groupBy(
    query: Query,
    columns: string[]
): Query {
    return {
        query: `${query.query} GROUP BY ${columns.join(', ')}`,
        params: [...query.params]
    };
}

export function orderBy(
    query: Query,
    columns: string[],
    direction: 'ASC' | 'DESC' = 'ASC'
): Query {
    return {
        query: `${query.query} ORDER BY ${columns.join(', ')} ${direction}`,
        params: [...query.params]
    };
}