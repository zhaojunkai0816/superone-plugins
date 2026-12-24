# 可观测性模板

> 搭日志、指标、健康检查时读；项目已有实现时跟随。

## slog 初始化

```go
func NewLogger(level string, w io.Writer, component string) *slog.Logger {
    var lv slog.Level
    switch strings.ToLower(level) {
    case "debug":
        lv = slog.LevelDebug
    case "warn":
        lv = slog.LevelWarn
    case "error":
        lv = slog.LevelError
    default:
        lv = slog.LevelInfo
    }
    h := slog.NewJSONHandler(w, &slog.HandlerOptions{Level: lv})
    return slog.New(h).With("component", component)
}
```

开发环境用可读 handler（如 tint），生产用 JSON；两者都走 slog，不换 API。

## request id 中间件

```go
type ctxKey int

const requestIDKey ctxKey = iota

func RequestID(next http.Handler) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        id := r.Header.Get("X-Request-ID")
        if id == "" {
            id = newID()
        }
        w.Header().Set("X-Request-ID", id)
        ctx := context.WithValue(r.Context(), requestIDKey, id)
        next.ServeHTTP(w, r.WithContext(ctx))
    })
}

func RequestIDFrom(ctx context.Context) string {
    id, _ := ctx.Value(requestIDKey).(string)
    return id
}
```

## 请求日志中间件

```go
func Logger(log *slog.Logger) func(http.Handler) http.Handler {
    return func(next http.Handler) http.Handler {
        return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
            start := time.Now()
            ww := &responseWriter{ResponseWriter: w, status: 200}
            next.ServeHTTP(ww, r)

            log.InfoContext(r.Context(), "http request",
                "method", r.Method,
                "route", routePattern(r),
                "status", ww.status,
                "duration_ms", time.Since(start).Milliseconds(),
                "request_id", RequestIDFrom(r.Context()),
            )
        })
    }
}

type responseWriter struct {
    http.ResponseWriter
    status int
}

func (w *responseWriter) WriteHeader(code int) {
    w.status = code
    w.ResponseWriter.WriteHeader(code)
}
```

`routePattern` 用路由模板（`/issues/{id}`），不用原始 URL，避免指标标签爆炸。

## Prometheus 指标

```go
var (
    httpRequests = promauto.NewCounterVec(prometheus.CounterOpts{
        Namespace: "issue",
        Name:      "http_requests_total",
        Help:      "Total HTTP requests by route and status.",
    }, []string{"method", "route", "status"})

    httpDuration = promauto.NewHistogramVec(prometheus.HistogramOpts{
        Namespace: "issue",
        Name:      "http_request_duration_seconds",
        Help:      "HTTP request latency.",
        Buckets:   prometheus.DefBuckets,
    }, []string{"method", "route"})
)

func Metrics(next http.Handler) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        start := time.Now()
        ww := &responseWriter{ResponseWriter: w, status: 200}
        next.ServeHTTP(ww, r)
        route := routePattern(r)
        httpRequests.WithLabelValues(r.Method, route, strconv.Itoa(ww.status)).Inc()
        httpDuration.WithLabelValues(r.Method, route).Observe(time.Since(start).Seconds())
    })
}
```

```go
mux.Handle("/metrics", promhttp.Handler()) // 独立端口或内网路由
```

## 数据库池指标

```go
prometheus.MustRegister(prometheus.NewGaugeFunc(prometheus.GaugeOpts{
    Namespace: "issue", Name: "db_pool_acquired_conns",
}, func() float64 { return float64(pool.Stat().AcquiredConns()) }))

prometheus.MustRegister(prometheus.NewGaugeFunc(prometheus.GaugeOpts{
    Namespace: "issue", Name: "db_pool_idle_conns",
}, func() float64 { return float64(pool.Stat().IdleConns()) }))
```

再补 `TotalConns`、`AcquireDuration`，用于判断池是否饱和。

## health / readiness

```go
func Health(w http.ResponseWriter, _ *http.Request) {
    w.WriteHeader(http.StatusOK)
    _, _ = w.Write([]byte("ok"))
}

func Ready(pool *pgxpool.Pool, redis *redis.Client) http.HandlerFunc {
    return func(w http.ResponseWriter, r *http.Request) {
        ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
        defer cancel()

        if err := pool.Ping(ctx); err != nil {
            http.Error(w, "database unavailable", http.StatusServiceUnavailable)
            return
        }
        if err := redis.Ping(ctx).Err(); err != nil {
            http.Error(w, "cache unavailable", http.StatusServiceUnavailable)
            return
        }
        w.WriteHeader(http.StatusOK)
        _, _ = w.Write([]byte("ready"))
    }
}
```

## 脱敏

```go
func redact(s string) string {
    if len(s) <= 4 {
        return "***"
    }
    return s[:2] + "***" + s[len(s)-2:]
}
```

- 日志字段明确列白名单，比事后脱敏可靠。
- 请求体、响应体需要留痕时只记长度或哈希，整段不入日志。
- 错误对象可能带 SQL 参数，落日志前检查。
