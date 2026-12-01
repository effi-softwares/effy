package com.effyshopping.mobile.kit.avatar

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals

/**
 * Saving a chosen avatar, for both apps. Its ViewModel outlives the page (one per kind of page), so the page must start over
 * each time it is opened - the defect this was written for: once saved, the page opened again with its button spinning.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class AvatarChoiceTest {
    @BeforeTest fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @AfterTest fun tearDown() = Dispatchers.resetMain()

    private class Offline : Exception()

    private val problemOf: (Exception) -> AvatarProblem = { if (it is Offline) AvatarProblem.OFFLINE else AvatarProblem.FAILED }

    @Test
    fun aSavedPageStartsOverWhenOpenedAgain() {
        val saved = mutableListOf<String>()
        val vm = AvatarChoiceViewModel({ saved += it }, problemOf)

        vm.choose("w04")
        assertEquals(AvatarChoiceState(saved = true), vm.state.value)
        vm.choose("m01")
        assertEquals(listOf("w04"), saved, "nothing more is saved while the page closes")

        vm.done()
        assertEquals(AvatarChoiceState(), vm.state.value, "opened again, it can be used again")
        vm.choose("t03")
        assertEquals(listOf("w04", "t03"), saved)
    }

    @Test
    fun aSaveThatFinishesAfterThePageWentStillSavesButLeavesTheNextPageAlone() {
        val answer = CompletableDeferred<Unit>()
        val saved = mutableListOf<String>()
        val vm = AvatarChoiceViewModel({ answer.await(); saved += it }, problemOf)

        vm.choose("m01")
        assertEquals(AvatarChoiceState(saving = true), vm.state.value)
        vm.done()
        answer.complete(Unit)

        assertEquals(listOf("m01"), saved)
        assertEquals(AvatarChoiceState(), vm.state.value)
    }

    @Test
    fun anyFailureIsSaidAndCanBeTriedAgain() {
        var fail: Exception? = Offline()
        val vm = AvatarChoiceViewModel({ fail?.let { throw it } }, problemOf)

        vm.choose("m01")
        assertEquals(AvatarChoiceState(problem = AvatarProblem.OFFLINE), vm.state.value)
        fail = IllegalStateException("anything else")
        vm.choose("m01")
        assertEquals(AvatarChoiceState(problem = AvatarProblem.FAILED), vm.state.value, "never a crash")
        vm.clearProblem()
        assertEquals(AvatarChoiceState(), vm.state.value)
        fail = null
        vm.choose("m01")
        assertEquals(AvatarChoiceState(saved = true), vm.state.value)
    }

    @Test
    fun theListIsOneTheCrowdTilesAndEveryIdIsUnique() {
        assertEquals(AVATARS.size, AVATARS.map { it.id }.toSet().size)
        assertEquals(0, OFFERED_AVATARS.size % (Crowd.COLUMNS * 2), "9 across, an even number of rows")
        assertEquals(Crowd(OFFERED_AVATARS.size).cells, OFFERED_AVATARS.size)
    }
}
