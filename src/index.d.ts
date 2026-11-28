interface Query {
    query: string;
    params: import('node:sqlite').SQLInputValue[];
}