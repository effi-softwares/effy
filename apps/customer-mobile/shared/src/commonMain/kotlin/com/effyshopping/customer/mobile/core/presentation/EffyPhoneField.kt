package com.effyshopping.customer.mobile.core.presentation

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.customer.mobile.core.phone.HOME_PHONE_COUNTRY
import com.effyshopping.customer.mobile.core.phone.PHONE_COUNTRIES
import com.effyshopping.customer.mobile.core.phone.PhoneCountry
import com.effyshopping.customer.mobile.core.phone.joinPhone
import com.effyshopping.customer.mobile.core.phone.splitPhone
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.customer.mobile.resources.lucide_chevron_down
import com.effyshopping.customer.mobile.design.EffyStorefrontShape
import com.effyshopping.mobile.design.EffySpacing
import org.jetbrains.compose.resources.painterResource

/**
 * A phone number with its country code picked beside it: a country button (Australia until another is picked) that opens the
 * country sheet, then the number. [value] is the number as saved ("+61 412 345 678", or an older "0412 345 678");
 * [onValueChange] gets it back whole. The same field wherever a phone is typed.
 */
@Composable
fun EffyPhoneField(
    label: String?,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    numberModifier: Modifier = Modifier,
    error: String? = null,
) {
    // Split once: a code shared by several countries (+1) must not jump back to the first of them as the shopper types.
    val start = remember { splitPhone(value) }
    var iso by rememberSaveable { mutableStateOf(start.first.iso) }
    var number by rememberSaveable { mutableStateOf(start.second) }
    var picking by remember { mutableStateOf(false) }
    val country = PHONE_COUNTRIES.first { it.iso == iso }

    Column(modifier.fillMaxWidth()) {
        label?.let { Text(it, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(bottom = EffySpacing.s)) }
        Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
            Row(
                Modifier.heightIn(min = EffySize.field).clip(EffyStorefrontShape.control)
                    .border(1.dp, MaterialTheme.colorScheme.outline, EffyStorefrontShape.control)
                    .clickable(role = Role.Button, onClickLabel = "Change country code") { picking = true }
                    .padding(horizontal = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(country.flag, fontSize = 20.sp)
                Text("+${country.dial}", style = MaterialTheme.typography.bodyLarge)
                Icon(painterResource(Res.drawable.lucide_chevron_down), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(14.dp))
            }
            EffyField(
                label = null,
                value = number,
                onValueChange = { number = it; onValueChange(joinPhone(country, it)) },
                modifier = numberModifier.weight(1f),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            )
        }
        error?.let { EffyInlineError(it, modifier = Modifier.padding(top = EffySpacing.s)) }
    }

    if (picking) {
        PhoneCountrySheet(country, onDismiss = { picking = false }) { picked ->
            iso = picked.iso
            picking = false
            onValueChange(joinPhone(picked, number))
        }
    }
}

/** Every country and its code: search, Australia pinned on top, then A-Z; the chosen one ticked. */
@Composable
private fun PhoneCountrySheet(chosen: PhoneCountry, onDismiss: () -> Unit, onPick: (PhoneCountry) -> Unit) {
    var query by remember { mutableStateOf("") }
    val q = query.trim().removePrefix("+").lowercase()
    val found = PHONE_COUNTRIES.filter { q.isEmpty() || it.name.lowercase().contains(q) || it.dial.startsWith(q) }
    EffySheet(title = "Country code", onDismiss = onDismiss, cancelLabel = null, fullHeight = true) {
        EffySearchField(value = query, placeholder = "Search countries", onValueChange = { query = it }, modifier = Modifier.heightIn(min = 56.dp))
        Column {
            if (q.isEmpty()) {
                Caption("Effy delivers in")
                CountryRow(HOME_PHONE_COUNTRY, HOME_PHONE_COUNTRY.iso == chosen.iso) { onPick(HOME_PHONE_COUNTRY) }
                Caption("All countries", Modifier.padding(top = EffySpacing.md))
            }
            found.forEachIndexed { i, country ->
                if (i > 0) EffyHairline(inset = false)
                CountryRow(country, country.iso == chosen.iso) { onPick(country) }
            }
        }
    }
}

@Composable
private fun Caption(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = modifier.padding(bottom = EffySpacing.xs))
}

@Composable
private fun CountryRow(country: PhoneCountry, selected: Boolean, onPick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffyMinTouchTarget).clickable(role = Role.Button, onClick = onPick).padding(vertical = EffySpacing.s),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        Text(country.flag, fontSize = 22.sp)
        Text(country.name, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Text("+${country.dial}", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (selected) {
            Icon(painterResource(Res.drawable.lucide_check), contentDescription = "Chosen", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
        }
    }
}
