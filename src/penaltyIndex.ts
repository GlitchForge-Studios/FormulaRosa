import {execute} from "./database/Execute.ts";
import {orderBy, select, where} from "./database/QueryBuilder.ts";

const data = execute(
    orderBy(where(select('sessions'), 'track_name', 'Melbourne'), ['track_name'])
)

console.log(data)