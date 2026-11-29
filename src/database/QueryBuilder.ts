import type {SQLInputValue} from 'node:sqlite';

type Operator = '=' | '!=' | '<>' | '>' | '<' | '>=' | '<=' | 'LIKE';

type JoinType = 'INNER' | 'LEFT' | 'RIGHT';

export function select(
    table: string,
    columns: string[] = ['*'],
    distinct: boolean = false
): Query {
    return {
        query: `SELECT ${distinct ? 'DISTINCT ' : ''}${columns.join(', ')}
                FROM ${table}`,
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

export function whereNull(
    query: Query,
    column: string
): Query {
    return {
        query: `${query.query} WHERE ${column} IS NULL`,
        params: [...query.params]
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

export function createTable(
    table: string,
    columns: TableColumn[]
): Query {

    const definitions: string[] = [];

    for (const column of columns) {
        let definition = `${column.name} ${column.dataType}`;

        if (column.primaryKey) {
            definition += ' PRIMARY KEY';
        }

        if (column.nullable === false) {
            definition += ' NOT NULL';
        }

        if (column.defaultValue !== undefined) {
            definition += ` DEFAULT ${column.defaultValue}`;
        }

        if (column.references) {
            definition += ` REFERENCES ${column.references.table}(${column.references.column})`;

            if (column.references.onDelete) {
                definition += ` ON DELETE ${column.references.onDelete}`;
            }
        }

        definitions.push(definition);
    }

    return {
        query: `CREATE TABLE IF NOT EXISTS ${table}
                (
                    ${definitions.join(', ')}
                )`,
        params: []
    };
}

export function insert(
    table: string,
    row: Record<string, SQLInputValue>
): Query {
    const columns = Object.keys(row);

    if (columns.length === 0) {
        throw new Error(`insert into ${table}: no columns given`);
    }

    const placeholders = columns.map(() => '?').join(', ');

    return {
        query: `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
        params: Object.values(row)
    };
}