import { Context } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';

declare const name = "dsh-paperlab";
declare const inject: readonly ["tools", "systemPrompt", "agents", "agentDefaultModel", "llm"];
interface Config {
    /** 工作台（FastAPI）触发 AI 修订的 HTTP 端口。 */
    triggerPort: number;
    /** 编译检查命令（在论文项目目录内执行）。 */
    latexCommand: string;
    /** 编译检查超时（秒）。 */
    maxCompileTimeoutSec: number;
}
declare const Config: Schema<Schemastery.ObjectS<{
    triggerPort: Schema<number, number>;
    latexCommand: Schema<string, string>;
    maxCompileTimeoutSec: Schema<number, number>;
}>, Schemastery.ObjectT<{
    triggerPort: Schema<number, number>;
    latexCommand: Schema<string, string>;
    maxCompileTimeoutSec: Schema<number, number>;
}>>;
declare function apply(ctx: Context, config: Config): void;

export { Config, apply, inject, name };
