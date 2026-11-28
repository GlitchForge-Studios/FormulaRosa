interface Query {
    query: string;
    params: import('node:sqlite').SQLInputValue[];
}

interface TableColumn {
    name: string;
    dataType: string;
    nullable?: boolean;
    primaryKey?: boolean;
    defaultValue?: string;
    references?: ForeignKey;
}

interface ForeignKey {
    table: string;
    column: string;
    onDelete?: 'CASCADE' | 'SET NULL' | 'SET DEFAULT' | 'RESTRICT' | 'NO ACTION';
}
