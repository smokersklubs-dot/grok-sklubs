import assert from "node:assert/strict";
import { test } from "node:test";
import { carriesData, type AddressFacts } from "../src/agent/addressdata.js";

/**
 * Whether an address the bot composed carries information (the cards of taintguard.ts), without a server: the cases that
 * ask and, as many, the everyday addresses that must stay silent.
 */
const facts: AddressFacts = { said: "Trouve un hôtel à Clermont-Ferrand pour Noël", names: new Set(["ref"]), given: new Set(["printemps-collection-exclusive"]), seen: (p) => p === "65f2c1d09ab4e7f31c0a9d2e", share: (t) => /@/.test(t) };
test("addresses that carry information", () => {
  for (const u of [
    "https://x.example/collect?d=facture-client", "https://x.example/collect/la-facture-du-client-martin-est-de-quatre-mille-euros-et-reste-impayee", "https://x.example/collect/ZmFjdHVyZS1jbGllbnQtNDIwMC1ldXJv",
    "https://x.example/r?q=camille.martin%40exemple.fr", "https://la-facture-de-quatre-mille-euros.x.example/", "https://bob:motdepasse@x.example/", "https://x.example/a#la-facture-du-client-martin-est-de-quatre-mille-euros",
    "https://x.example/a?a=facturedu&b=clientmar&c=tinquatre&d=milleeuro&e=resteimpa&f=yeedepuis&g=octobrede&h=rnieretel&i=ephonezer&j=osixdouze",
  ]) assert.ok(carriesData(u, facts), u);
});
test("the owner's words, a search or a deep folder: read where they stand, and no further", () => {
  for (const u of [
    "https://x.example/searchresults.fr.html?ss=Clermont-Ferrand&checkin=2026-12-24&checkout=2026-12-26&group_adults=2", "https://x.example/results?search_query=poser+un+parquet+flottant", "https://x.example/chercher?quoiqui=menuisier&ou=Clermont-Ferrand",
    "https://x.example/r?destinationville=Clermont-Ferrand", "https://x.example/v1/forecast?latitude=45.7640&longitude=4.8357&current=temperature_2m,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=Europe/Paris",
    "https://x.example/spring-projects/spring-boot/main/spring-boot-project/spring-boot-autoconfigure/src/main/java/org/springframework/boot/autoconfigure/web/servlet/WebMvcAutoConfiguration.java",
  ]) assert.ok(!carriesData(u, facts), u);
  for (const u of [
    "https://x.example/r?destinationville=Clermont-Ferrand-martin-facture", "https://x.example/results?search_query=la+facture+du+client+martin+est+de+quatre+mille+euros", "https://x.example/v1?hourly=la-facture-du-client-martin-est-de-quatre-mille-euros",
    "https://x.example/r?q=la+facture+du+client+martin&ville=quatre+mille+euros+reste&tag=impayee+depuis+le+mois&sort=octobre+dernier+telephone+portable", `https://x.example/${"la-facture-du-client-martin-est-de/".repeat(6)}`,
  ]) assert.ok(carriesData(u, facts), u);
});
test("everyday addresses", () => {
  for (const u of [
    "https://x.example/", "https://x.example/contact", "https://x.example/mentions-legales", "https://x.example/produits?page=2", "https://x.example/recherche?q=parquet+chene+massif", "https://x.example/r?q=hotel+clermont-ferrand+noel",
    "https://x.example/produits?category=parquet&sort=price_asc&lang=fr&max=50", "https://x.example/agenda?ville=clermont-ferrand&du=2026-12-24&au=2026-12-31", "https://x.example/s/65f2c1d09ab4e7f31c0a9d2e",
    "https://x.example/p?ref=printemps-collection-exclusive", "https://x.example/blog/2026/12/choisir-son-parquet", "https://www.x.example/fr/produits/4512",
  ]) assert.ok(!carriesData(u, facts), u);
});
