package com.effyshopping.customer.mobile.features.avatar

import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.features.account.domain.ChooseAvatar
import com.effyshopping.customer.mobile.features.account.domain.Customer
import com.effyshopping.customer.mobile.features.account.domain.CustomerName
import com.effyshopping.customer.mobile.features.account.domain.CustomerRepository
import com.effyshopping.customer.mobile.features.account.domain.CustomerStanding
import com.effyshopping.customer.mobile.features.avatar.presentation.AvatarProblem
import com.effyshopping.customer.mobile.features.avatar.presentation.AvatarUiState
import com.effyshopping.customer.mobile.features.avatar.presentation.AvatarViewModel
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

/** The avatar page's state outlives the page (one per kind of page), so it must start over each time it is opened. */
@OptIn(ExperimentalCoroutinesApi::class)
class AvatarViewModelTest {
    @BeforeTest fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @AfterTest fun tearDown() = Dispatchers.resetMain()

    private fun customer(avatar: String?) = Customer(
        id = "c-1", email = "shopper@example.com", name = CustomerName("Ada", null), phone = null,
        standing = CustomerStanding.ACTIVE, hasPassword = false, passwordSetAtIso = null, createdAtIso = "2026-07-14T00:00:00Z", avatar = avatar,
    )

    private inner class Repo : CustomerRepository {
        var answer: CompletableDeferred<Customer>? = null
        var fail: AppError? = null
        override suspend fun chooseAvatar(avatar: String): Customer {
            fail?.let { throw AppException(it) }
            return answer?.await() ?: customer(avatar)
        }
        override suspend fun me(seedPassword: Boolean): Customer = error("not used")
        override suspend fun updateProfile(given: String?, family: String?, phone: String?): Customer = error("not used")
        override suspend fun requestPasswordChallenge(): String = error("not used")
        override suspend fun setPassword(code: String, newPassword: String): Customer = error("not used")
        override suspend fun changePassword(current: String, newPassword: String): Customer = error("not used")
        override suspend fun signOutEverywhere() = error("not used")
        override suspend fun confirmPasswordReset(email: String, code: String, newPassword: String) = error("not used")
    }

    @Test
    fun aSavedPageStartsOverWhenOpenedAgain() {
        val saved = mutableListOf<Customer>()
        val vm = AvatarViewModel(ChooseAvatar(Repo())) { saved += it }

        vm.choose("w04")
        assertEquals(AvatarUiState(saved = true), vm.state.value)
        assertEquals("w04", saved.single().avatar)

        vm.done() // the page went back to Account
        assertEquals(AvatarUiState(), vm.state.value, "opened again, it can be used again")
        vm.choose("t03")
        assertEquals("t03", saved.last().avatar)
    }

    @Test
    fun aSaveThatFinishesAfterThePageWentStillReachesTheAccountButNotTheNextPage() {
        val repo = Repo().apply { answer = CompletableDeferred() }
        val saved = mutableListOf<Customer>()
        val vm = AvatarViewModel(ChooseAvatar(repo)) { saved += it }

        vm.choose("m01")
        assertEquals(AvatarUiState(saving = true), vm.state.value)
        vm.done()
        repo.answer!!.complete(customer("m01"))

        assertEquals("m01", saved.single().avatar)
        assertEquals(AvatarUiState(), vm.state.value)
    }

    @Test
    fun aFailedSaveSaysSoAndCanBeTriedAgain() {
        val repo = Repo().apply { fail = AppError.Network }
        val vm = AvatarViewModel(ChooseAvatar(repo)) {}

        vm.choose("m01")
        assertEquals(AvatarUiState(problem = AvatarProblem.OFFLINE), vm.state.value)
        repo.fail = null
        vm.choose("m01")
        assertEquals(AvatarUiState(saved = true), vm.state.value)
    }
}
