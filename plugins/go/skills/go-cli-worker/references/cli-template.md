# Go CLI 骨架（cobra）

> 新建 CLI 或改造命令树时读；项目已有 CLI 框架时跟随。

## 目录

```text
cmd/<cli>/main.go          # 只调 cli.Execute()
internal/cli/root.go       # 根命令、全局 flag、Execute
internal/cli/issue.go      # issue 子命令
internal/cli/config.go     # 配置合并
internal/<domain>/         # 命令复用的业务逻辑
```

## main.go

```go
package main

import (
    "os"

    "example.com/project/internal/cli"
)

func main() {
    os.Exit(cli.Execute())
}
```

## root.go

```go
package cli

import (
    "context"
    "fmt"
    "os"
    "os/signal"
    "syscall"

    "github.com/spf13/cobra"
)

type globalOptions struct {
    configPath string
    verbose    bool
    json       bool
}

func Execute() int {
    ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
    defer stop()

    root := newRootCmd()
    if err := root.ExecuteContext(ctx); err != nil {
        fmt.Fprintln(os.Stderr, err)
        return exitCode(err)
    }
    return 0
}

func newRootCmd() *cobra.Command {
    opts := &globalOptions{}

    root := &cobra.Command{
        Use:           "app",
        Short:         "app command line",
        SilenceUsage:  true,
        SilenceErrors: true,
    }
    root.PersistentFlags().StringVar(&opts.configPath, "config", "", "config file path")
    root.PersistentFlags().BoolVarP(&opts.verbose, "verbose", "v", false, "verbose logging")
    root.PersistentFlags().BoolVar(&opts.json, "json", false, "output JSON")

    root.AddCommand(newIssueCmd(opts))
    return root
}

func exitCode(err error) int {
    var usageErr *usageError
    if errors.As(err, &usageErr) {
        return 2
    }
    return 1
}
```

- `SilenceUsage`、`SilenceErrors` 置 true，防止错误时打印整段 help。
- 错误由 CLI 自己打印一次。
- 全局 flag 挂 `PersistentFlags`，子命令继承。

## 子命令

```go
func newIssueCmd(g *globalOptions) *cobra.Command {
    cmd := &cobra.Command{
        Use:   "issue",
        Short: "manage issues",
    }
    cmd.AddCommand(newIssueListCmd(g), newIssueCreateCmd(g))
    return cmd
}

func newIssueListCmd(g *globalOptions) *cobra.Command {
    var status string
    var limit int

    cmd := &cobra.Command{
        Use:   "list",
        Short: "list issues",
        RunE: func(cmd *cobra.Command, _ []string) error {
            cfg, err := loadConfig(g)
            if err != nil {
                return err
            }
            svc, err := newIssueService(cmd.Context(), cfg)
            if err != nil {
                return err
            }
            issues, err := svc.List(cmd.Context(), ListInput{Status: status, Limit: limit})
            if err != nil {
                return fmt.Errorf("list issues: %w", err)
            }
            return printIssues(os.Stdout, issues, g.json)
        },
    }
    cmd.Flags().StringVar(&status, "status", "", "filter by status")
    cmd.Flags().IntVar(&limit, "limit", 20, "max items")
    return cmd
}
```

## 配置合并

```go
type Config struct {
    APIURL string
    Token  string
}

func loadConfig(g *globalOptions) (Config, error) {
    cfg := Config{APIURL: "http://localhost:8080", Token: os.Getenv("APP_TOKEN")}

    path := g.configPath
    if path == "" {
        path = defaultConfigPath()
    }
    if data, err := os.ReadFile(path); err == nil {
        if err := yaml.Unmarshal(data, &cfg); err != nil {
            return cfg, fmt.Errorf("parse %s: %w", path, err)
        }
    } else if !errors.Is(err, fs.ErrNotExist) {
        return cfg, fmt.Errorf("read %s: %w", path, err)
    }
    // 环境变量覆盖，flag 最后覆盖（在命令内显式处理）
    if v := os.Getenv("APP_API_URL"); v != "" {
        cfg.APIURL = v
    }
    return cfg, nil
}
```

优先级：flag → env → file → default，凭据只从环境变量或密钥链读。

## 输出

```go
func printIssues(w io.Writer, issues []Issue, asJSON bool) error {
    if asJSON {
        enc := json.NewEncoder(w)
        enc.SetIndent("", "  ")
        return enc.Encode(issues)
    }
    tw := tabwriter.NewWriter(w, 0, 4, 2, ' ', 0)
    fmt.Fprintln(tw, "ID\tSTATUS\tTITLE")
    for _, it := range issues {
        fmt.Fprintf(tw, "%s\t%s\t%s\n", it.ID, it.Status, it.Title)
    }
    return tw.Flush()
}
```

- 人类可读默认，`--json` 给脚本。
- 表头与列宽保持稳定。
- 不把日志写进 stdout。
