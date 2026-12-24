# 最小示例：一个聚合走通四层（task）

> 搭多模块骨架、新聚合落包、审生成结果时，按「目录树（多模块全貌）」逐包对齐，生成后过「Checklist（骨架生成后逐包核对）」的核对清单。类代码按需抄形态：Controller 要薄，接口和实现分开，infra 用 IService 四件套。
> 聚合名 `task`、包名 `com.example.app`、模块名 `<app>-xxx` 都是占位，换成实际业务即可。

## 目录树（多模块全貌）

```
<app>/                                               Maven 多模块工程根
├── <app>-common/                                    公共基础模块（多层消费横切的落点：
│   └── …/BizException · ErrorCode · PageResult      BizException/ErrorCode/PageResult 等；
│                                                    公司有既有 common jar 则用它的，没有就自建本模块）
├── <app>-domain/                                    零兄弟依赖（最底层，可依赖 common）
│   └── src/main/java/com/example/app/task/
│       ├── entity/TaskEntity.java                   领域实体（不变量校验）
│       ├── enums/TaskStatus.java                    聚合枚举
│       ├── dto/TaskAssignCommand.java               领域读写模型（Command/QueryDto/Result，按需）
│       ├── repository/TaskRepository.java           仓储接口（实现在 infra）
│       └── service/
│           ├── TaskDomainService.java               领域服务接口
│           └── impl/TaskDomainServiceImpl.java      领域规则实现
├── <app>-infrastructure/                            pom 依赖 domain
│   └── src/main/java/com/example/app/task/
│       ├── repo/                                    四件套收拢在此（不平铺）
│       │   ├── po/TaskPo.java                       持久化对象（@TableName）
│       │   ├── mapper/TaskMapper.java               BaseMapper（只被 ServiceImpl 持有）
│       │   ├── service/
│       │   │   ├── TaskService.java                 extends IService<TaskPo>
│       │   │   └── impl/TaskServiceImpl.java        extends ServiceImpl<TaskMapper, TaskPo>
│       │   └── repository/TaskRepositoryImpl.java   implements domain 的 TaskRepository
│       └── converter/TaskPoEntityConverter.java     Po ↔ Entity
│       （按需：client/ 外部调用、parser/ writer/ 文件解析导出等技术子包）
├── <app>-biz/                                       pom 依赖 domain
│   └── src/main/java/com/example/app/task/
│       ├── TaskBizService.java                      接口平铺聚合根（biz 不建 model 包）
│       └── impl/TaskBizServiceImpl.java             编排 + 事务边界
│       （按需：listener/ 事件消费、handler/ 调度任务）
└── <app>-web/                                       pom 依赖 biz + domain + infrastructure（启动模块）
    └── src/main/java/com/example/app/
        ├── Application.java                         启动类（模块根包）
        ├── config/…                                 模块级全局配置（按需，如 Jackson）
        └── task/
            ├── controller/TaskController.java       薄控制器
            ├── request/TaskCreateRequest.java       入参（@Valid）
            ├── vo/TaskVo.java                       出参
            └── converter/
                ├── TaskRequestConverter.java        Request → Entity（converter 第一选择）
                └── TaskVoEntityConverter.java       Entity → Vo
```

- `src/test/java` 与 main 同构镜像（聚合包 + 层内子包），测试类跟着被测类走。
- pom 依赖方向与成环坑见 [`module-dependency.md`](module-dependency.md)；repo 四件套细则见 [`mybatis-plus.md`](mybatis-plus.md)。

## web 层（协议适配）

```java
// <app>-web: task.controller.TaskController —— 薄：@Valid → 调 biz → 转 Vo 组装响应
@RestController
@RequestMapping("/task")
@RequiredArgsConstructor
public class TaskController {

    private final TaskBizService taskBizService;                 // biz 的接口
    private final TaskRequestConverter taskRequestConverter;     // Request → Entity（converter 第一选择）
    private final TaskVoEntityConverter taskVoEntityConverter;

    @PostMapping
    public ApiResult<Long> create(@Valid @RequestBody TaskCreateRequest request) {
        return ApiResult.success(taskBizService.create(taskRequestConverter.toEntity(request)));   // Request 止步 web 层，转 Entity 入 biz
    }

    @GetMapping("/list")
    public ApiResult<List<TaskVo>> list() {
        List<TaskEntity> entities = taskBizService.listAll();    // biz 返回 domain Entity
        return ApiResult.success(taskVoEntityConverter.toVoList(entities));    // web 层转 Vo
    }
}
```

```java
// <app>-web: task.request.TaskCreateRequest —— 协议对象只在 web 层出现
@Data
public class TaskCreateRequest {

    @NotBlank(message = "任务标题不能为空")
    @Size(max = 100, message = "任务标题最长 100 字")
    private String title;
}
```

```java
// <app>-web: task.converter.TaskRequestConverter —— 入参映射走 converter（第一选择），controller 禁手写 builder/setter 组装 Entity
@Mapper(componentModel = "spring")
public interface TaskRequestConverter {

    TaskEntity toEntity(TaskCreateRequest request);
}
```

```java
// <app>-web: task.vo.TaskVo
@Data
public class TaskVo {
    private Long id;
    private String title;
    private Integer status;              // 枚举 code 出接口（见 `java:java-coding-style` 的 `references/enum-design.md`）
    private LocalDateTime createdAt;
}
```

```java
// <app>-web: task.converter.TaskVoEntityConverter —— 跨层映射放 web，不污染 domain
@Mapper(componentModel = "spring")
public interface TaskVoEntityConverter {

    TaskVo toVo(TaskEntity entity);

    List<TaskVo> toVoList(List<TaskEntity> entities);
}
```

## biz 层（业务编排）

```java
// <app>-biz: task.TaskBizService —— 接口平铺聚合根；签名只用 domain 类型，不建 model 包
public interface TaskBizService {

    /** 创建任务，返回新任务 ID（实体写：Entity 入参，Request 已在 web 层转 Entity）。 */
    Long create(TaskEntity task);

    /** 全部任务（web 层转 Vo 直出）。 */
    List<TaskEntity> listAll();
}
```

```java
// <app>-biz: task.impl.TaskBizServiceImpl —— 编排 + 事务边界；不注入任何 infra 类型
@Service
@RequiredArgsConstructor
public class TaskBizServiceImpl implements TaskBizService {

    private final TaskDomainService taskDomainService;    // 只依赖 domain

    @Override
    @Transactional
    public Long create(TaskEntity task) {
        return taskDomainService.create(task).getId();    // 编排薄时甚至可直接透传；规则在 domain
    }

    @Override
    public List<TaskEntity> listAll() {
        return taskDomainService.listAll();
    }
}
```

## domain 层（领域规则）

```java
// <app>-domain: task.entity.TaskEntity —— 领域实体；核心不变量尽量放实体（可偏贫血，但别散在 biz）
@Data
public class TaskEntity {
    private Long id;
    private String title;
    private Integer status;              // TaskStatus.code
    private LocalDateTime createdAt;

    /** 领域不变量：终态任务不可改。 */
    public void assertModifiable() {
        if (TaskStatus.DONE.codeEquals(status)) {
            throw new IllegalStateException("已完结的任务不可修改");
        }
    }
}
```

```java
// <app>-domain: task.enums.TaskStatus
@Getter
@RequiredArgsConstructor
public enum TaskStatus {
    OPEN(1, "进行中"),
    DONE(2, "已完结");

    private final Integer code;
    private final String label;

    public boolean codeEquals(Integer code) {
        return this.code.equals(code);
    }
}
```

```java
// <app>-domain: task.dto.TaskAssignCommand —— Command/QueryDto/Result 放 dto/，不放 service 包、不放 biz
@Data
public class TaskAssignCommand {
    private Long taskId;
    private Long assigneeId;
}
```

```java
// <app>-domain: task.repository.TaskRepository —— 接口在 domain，实现在 infra（依赖倒置）
public interface TaskRepository {

    TaskEntity save(TaskEntity entity);

    List<TaskEntity> findAll();

    boolean existsByTitle(String title);
}
```

```java
// <app>-domain: task.service.TaskDomainService —— 领域服务接口
public interface TaskDomainService {

    TaskEntity create(TaskEntity task);

    List<TaskEntity> listAll();
}
```

```java
// <app>-domain: task.service.impl.TaskDomainServiceImpl —— 业务规则在此；只依赖 Repository 接口，@Service 由 Spring 扫描（无需 web 装配 Config）
@Service
@RequiredArgsConstructor
public class TaskDomainServiceImpl implements TaskDomainService {

    private final TaskRepository taskRepository;          // domain 的接口，Spring 注入 infra 实现

    @Override
    public TaskEntity create(TaskEntity task) {
        if (taskRepository.existsByTitle(task.getTitle())) {   // 业务规则（重名拒绝）在 domain，不在 web/biz
            throw new IllegalStateException("同名任务已存在");
        }
        task.setStatus(TaskStatus.OPEN.getCode());        // 实体缺省值由 domain 补全（converter 只做字段映射）
        return taskRepository.save(task);
    }

    @Override
    public List<TaskEntity> listAll() {
        return taskRepository.findAll();
    }
}
```

## infrastructure 层（技术实现）

```java
// <app>-infrastructure: task.repo.po.TaskPo —— 只在 infra 出现，经 Converter 转 Entity，不外泄
@Data
@TableName("task")
public class TaskPo {
    private Long id;
    private String title;
    private Integer status;
    private LocalDateTime createdAt;
}
```

```java
// <app>-infrastructure: task.repo.mapper.TaskMapper —— 只被 ServiceImpl 持有，对 RepositoryImpl 不可见
public interface TaskMapper extends BaseMapper<TaskPo> {
}
```

```java
// <app>-infrastructure: task.repo.service.TaskService —— IService 薄壳
public interface TaskService extends IService<TaskPo> {
}
```

```java
// <app>-infrastructure: task.repo.service.impl.TaskServiceImpl
@Service
public class TaskServiceImpl extends ServiceImpl<TaskMapper, TaskPo> implements TaskService {
}
```

```java
// <app>-infrastructure: task.repo.repository.TaskRepositoryImpl —— implements domain 接口（infra 依赖 domain 的证据）
// 注入 IService（不是 Mapper）查库；细则见 references/mybatis-plus.md
@Repository
@RequiredArgsConstructor
public class TaskRepositoryImpl implements TaskRepository {

    private final TaskService taskService;                // IService
    private final TaskPoEntityConverter converter;

    @Override
    public TaskEntity save(TaskEntity entity) {
        TaskPo po = converter.entity2Po(entity);
        taskService.save(po);
        return converter.po2Entity(taskService.getById(po.getId()));
    }

    @Override
    public List<TaskEntity> findAll() {
        return taskService.list().stream().map(converter::po2Entity).collect(Collectors.toList());
    }

    @Override
    public boolean existsByTitle(String title) {
        return taskService.exists(Wrappers.<TaskPo>lambdaQuery().eq(TaskPo::getTitle, title));
    }
}
```

```java
// <app>-infrastructure: task.converter.TaskPoEntityConverter —— Po ↔ Entity（infra 层自己的 converter）
@Mapper(componentModel = "spring")
public interface TaskPoEntityConverter {

    TaskEntity po2Entity(TaskPo po);

    TaskPo entity2Po(TaskEntity entity);
}
```

## Checklist（骨架生成后逐包核对）

- [ ] 四模块子包全部在白名单内，无 `model/`、`query/`、`file/` 等自造包。
- [ ] infra 四件套收拢在 `<聚合>/repo/`，继承链完整，RepositoryImpl 注入 IService。
- [ ] biz 只有 `TaskBizService` 接口与 impl，无 Config、无 model 包。
- [ ] biz、domain 签名无 Request、Vo，实体写已由 web converter 转 Entity。
- [ ] Command、QueryDto、Result 放 domain 的 `dto/`，service 包只有领域服务。
- [ ] Po 只在 infra，domain、biz、web 无 Po import，转换器双端点名。
- [ ] BizException、PageResult 在公共基础模块，ApiResult 在 web 模块级包。
- [ ] 包路径无层名段，聚合直接挂应用根包。
- [ ] 外部调用、文件解析、导出落在 infra 的 `client/`、`parser/`、`writer/`。
