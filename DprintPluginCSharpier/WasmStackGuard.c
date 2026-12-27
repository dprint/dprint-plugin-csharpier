#include <stdint.h>

// NativeAOT-LLVM stores GC-tracked managed locals on a separate 1 MiB upward-growing
// shadow stack, while RuntimeHelpers.EnsureSufficientExecutionStack only checks the
// LLVM native stack. Cap shadow stack usage at 256 KiB so deep recursion throws
// InsufficientExecutionStackException before overflowing either the shadow stack or
// a Wasm host's call stack (such as V8).
#define SHADOW_STACK_LIMIT (256u * 1024u)

extern void *RhpGetCurrentThreadShadowStackBottom(void *shadow_stack);
extern void
__real_S_P_CoreLib_System_Runtime_CompilerServices_RuntimeHelpers__EnsureSufficientExecutionStack(
    void *shadow_stack
);
extern uint8_t
__real_S_P_CoreLib_System_Runtime_CompilerServices_RuntimeHelpers__TryEnsureSufficientExecutionStack(
    void *shadow_stack
);
extern void
dprint_plugin_csharpier_Dprint_Plugins_CSharpier_WasmExports__ThrowInsufficientExecutionStack(
    void *shadow_stack
);

static int has_sufficient_shadow_stack(void *shadow_stack);

void __wrap_S_P_CoreLib_System_Runtime_CompilerServices_RuntimeHelpers__EnsureSufficientExecutionStack(
    void *shadow_stack
)
{
    if (!has_sufficient_shadow_stack(shadow_stack))
    {
        dprint_plugin_csharpier_Dprint_Plugins_CSharpier_WasmExports__ThrowInsufficientExecutionStack(
            shadow_stack
        );
        return;
    }

    __real_S_P_CoreLib_System_Runtime_CompilerServices_RuntimeHelpers__EnsureSufficientExecutionStack(
        shadow_stack
    );
}

uint8_t
__wrap_S_P_CoreLib_System_Runtime_CompilerServices_RuntimeHelpers__TryEnsureSufficientExecutionStack(
    void *shadow_stack
)
{
    if (!has_sufficient_shadow_stack(shadow_stack))
        return 0;

    return __real_S_P_CoreLib_System_Runtime_CompilerServices_RuntimeHelpers__TryEnsureSufficientExecutionStack(
        shadow_stack
    );
}

static int has_sufficient_shadow_stack(void *shadow_stack)
{
    uintptr_t bottom = (uintptr_t)RhpGetCurrentThreadShadowStackBottom(shadow_stack);
    return bottom == 0 || (uintptr_t)shadow_stack - bottom < SHADOW_STACK_LIMIT;
}
