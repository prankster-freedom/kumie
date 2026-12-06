// kumie CLI の起動口。出力を書き切ってから終了コードを返す。

import { main } from "./main.ts";

process.exitCode = main(process.argv.slice(2));
